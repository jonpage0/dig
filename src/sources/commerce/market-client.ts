import { Effect, Result } from "effect";
import { paidRequest, type PaidHttp } from "../../core/http.ts";
import { failed, outcome, type ActionContext, type ActionOutcome, type BillingPolicy } from "../../core/plugin.ts";
import type { ReceiptCost } from "../../core/cost.ts";
import { justOneGet, parseProviderJson, rejection, type Params, type ProviderFailure } from "../shared/justone.ts";
import { asRecord, firstString, MISSING_NEXSCOPE_KEY, nexscopeApiKey } from "./helpers.ts";

export type MarketRequest =
  | { provider: "justone"; path: `/api/${string}`; params: Params }
  | { provider: "nexscope"; path: "/dl/productSearch" | "/alibaba1688/productDetail" | "/alibaba1688/imageSearch" |
        "/aliexpress/productSearch" | "/aliexpress/productDetail"; params: Params };

type MarketReply = ProviderFailure | { ok: true; data: unknown };
const taskPath = "/aliexpress/tasks/";
const pending = new Set(["PENDING", "QUEUED", "SUBMITTING", "SUBMITTED", "ACCEPTED", "PROCESSING", "RUNNING", "IN_PROGRESS"]);
const finished = new Set(["SUCCESS", "SUCCEEDED", "COMPLETED", "DONE", "FINISHED"]);
const validId = (id: string) => /^[a-zA-Z0-9_-]{1,160}$/.test(id);

function taskState(body: unknown) {
  const root = asRecord(body);
  const data = asRecord(root?.data);
  return {
    state: firstString(data?.status)?.toUpperCase() ?? "",
    id: firstString(data?.taskId),
    usage: asRecord(data?.usage),
    data,
  };
}

// Nexscope's cost and costToken are not charges. Task progress may show zero until settlement.
// A pending capture is followed only by a GET. An abandoned final capture is marked interrupted.
export const marketBilling = {
  charge({ label, body }) {
    if (!label.startsWith("nexscope/")) return { cost: null };
    const { state, id, usage } = taskState(body);
    if (label.startsWith("nexscope/aliexpress/") && id && validId(id) && pending.has(state)) {
      return { cost: [] };
    }
    const credits = usage?.chargedCredits;
    if (String(usage?.billingStatus) === "PENDING" || typeof credits !== "number" || !Number.isFinite(credits) || credits < 0 ||
      (credits === 0 && !["SETTLED", "CHARGED", "REFUNDED", "FREE"].includes(String(usage?.billingStatus)))) {
      return { cost: null };
    }
    return { cost: [{ amount: credits, unit: "Nexscope credits" }] };
  },
} satisfies Exclude<BillingPolicy, "free">;

// Recovery runs outside executeAction. Do not submit a POST or count a status read
// as another paid collection. Only a final usage record can establish the charge.
export function recoverMarket(
  id: string, ctx: ActionContext,
  read: (ctx: ActionContext, id: string) => Effect.Effect<ActionOutcome, never, PaidHttp>,
) {
  return Effect.gen(function* () {
    if (!validId(id)) return null;
    let final: ReceiptCost = { cost: null };
    const result = yield* read({
      ...ctx,
      keep: (label, status, body, headers, interrupted) => {
        ctx.keep(label, status, body, headers, interrupted);
        const task = taskState(body);
        if (!interrupted && task.id === id && finished.has(task.state)) {
          final = marketBilling.charge({ label, status, body });
        }
      },
    }, id);
    return { ...result, details: { ...result.details, ...final } };
  });
}

export function marketRequest(
  request: MarketRequest,
  ctx: ActionContext,
  recoverId?: string,
): Effect.Effect<MarketReply, never, PaidHttp> {
  return Effect.gen(function* () {
    if (request.provider === "justone") {
      if (recoverId !== undefined) return rejection("This route cannot resume a Nexscope job.");
      const answer = yield* justOneGet(request.path, request.params, ctx);
      return answer.ok ? { ok: true as const, data: answer.payload.data } : answer;
    }
    const key = nexscopeApiKey();
    if (!key) return rejection(MISSING_NEXSCOPE_KEY);
    const asyncRoute = request.path.startsWith("/aliexpress/");
    if (recoverId !== undefined && (!asyncRoute || !validId(recoverId))) return rejection("Invalid Nexscope recovery ID.");
    let id = recoverId;
    const last = recoverId !== undefined ? 0 : 24;
    for (let step = 0; step <= last; step++) {
      if (ctx.signal.aborted) return rejection("Nexscope request cancelled", true);
      const path = id ? taskPath + id : request.path;
      const call = yield* Effect.result(paidRequest({
        url: "https://api.nexscope.ai" + path,
        method: id ? "GET" : "POST",
        headers: { Authorization: "Bearer " + key, Accept: "application/json" },
        ...(!id ? { body: request.params } : {}),
        followRedirects: false,
        signal: ctx.signal,
        label: "nexscope" + path,
        parseJson: parseProviderJson,
        keep: (label, status, body, headers, interrupted) => {
          const task = taskState(body);
          const unfinished = asyncRoute && pending.has(task.state) && (
            step === last || !task.id || !validId(task.id) || (id !== undefined && task.id !== id) ||
            status !== 200 || asRecord(body)?.code !== 0
          );
          ctx.keep(label, status, body, headers, interrupted || unfinished);
        },
        timeoutMs: recoverId !== undefined ? 8_000 : 75_000,
      }));
      if (Result.isFailure(call)) {
        return ctx.signal.aborted ? rejection("Nexscope request cancelled", true)
          : rejection("Nexscope did not return a complete response. Cost unknown. Do not resubmit.");
      }
      const { payload, status } = call.success;
      const root = asRecord(payload);
      if (status !== 200 || root?.code !== 0) {
        return rejection("Nexscope HTTP " + status + ", code " + (root?.code ?? "unknown") +
          ". " + (firstString(root?.msg, root?.message) ?? "No usable result.").slice(0, 300));
      }
      const task = taskState(root);
      if (!asyncRoute) {
        const business = task.data;
        if (business?.errcode != null && !["0", "200"].includes(String(business.errcode))) {
          return rejection("Nexscope rejected the lookup (code " + business.errcode + ").");
        }
        return { ok: true as const, data: root.data };
      }
      if (!task.id || !validId(task.id) || (id !== undefined && id !== task.id)) {
        return rejection("Unexpected Nexscope task ID. Do not resubmit.");
      }
      if (finished.has(task.state)) return { ok: true as const, data: task.data?.result };
      if (!pending.has(task.state)) return rejection("Nexscope task ended with status " + (task.state || "unknown") + ".");
      if (!id) ctx.reportRemoteJobId?.(task.id);
      id = task.id;
      if (step < last) {
        ctx.progress({ progress: step + 1, message: "Waiting for the existing AliExpress result." });
        yield* Effect.sleep(step < 3 ? 1500 : 3500);
      }
    }
    return rejection("Nexscope task " + id + " is still pending. Do not submit another collection.");
  });
}

export const marketFailure = (result: ProviderFailure) =>
  result.cancelled ? outcome("cancelled", "Research call cancelled") : failed(result.error);
