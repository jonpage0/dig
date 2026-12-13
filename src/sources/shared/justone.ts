import { Effect, Result } from "effect";
import { paidRequest, type PaidHttp } from "../../core/http.ts";
import { setOutsideChat, type ActionContext } from "../../core/plugin.ts";

export const JUSTONE_PROVIDER = { name: "Just One API", url: "https://justoneapi.com" };
export type Params = Record<string, string | number | boolean | undefined>;
export type ProviderFailure = { readonly ok: false; readonly cancelled: boolean; readonly error: string };
export const rejection = (error: string, cancelled = false): ProviderFailure => ({ ok: false, cancelled, error });

/** Preserve original long integer identifiers, including those in JSON-encoded data. */
export function parseProviderJson(text: string): unknown {
  return JSON.parse(text.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, token =>
    /^-?\d{16,}$/.test(token) ? JSON.stringify(token) : token));
}

type Reply = {
  readonly ok: true;
  readonly payload: Record<string, unknown>;
  readonly httpStatus: number;
  readonly durationMs: number;
  readonly requestId: string | null;
};

/** Only fixed read endpoints. Keep the path as evidence, never the token-bearing URL. */
export function justOneGet(
  path: `/api/${string}`,
  params: Params,
  ctx: Pick<ActionContext, "signal" | "keep">,
): Effect.Effect<Reply | ProviderFailure, never, PaidHttp> {
  return Effect.gen(function* () {
    const token = process.env.JUSTONE_API_KEY?.trim();
    if (!token) return rejection("JUSTONE_API_KEY is not set in Dig's keys.env. " + setOutsideChat());
    const url = new URL(path, process.env.JUSTONE_BASE_URL?.trim() || "https://api.justoneapi.com");
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    url.searchParams.set("token", token);
    const call = yield* Effect.result(paidRequest({
      url: url.href,
      method: "GET",
      headers: { Accept: "application/json" },
      followRedirects: false,
      signal: ctx.signal,
      timeoutMs: 120_000,
      keep: ctx.keep,
      label: path.slice(5),
      parseJson: parseProviderJson,
    }));
    if (Result.isFailure(call)) {
      return ctx.signal.aborted
        ? rejection("Just One API request cancelled", true)
        : rejection("Just One API transport failed (token-bearing diagnostics withheld). Cost unknown. Do not repeat the request.");
    }
    const { payload, status, durationMs, requestId } = call.success;
    if (status < 200 || status >= 300) return rejection("Just One API returned HTTP " + status);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return rejection("Just One API returned a non-object JSON payload");
    }
    const body = payload as Record<string, unknown>;
    if (body.code !== 0 && body.code !== "0") {
      const code = typeof body.code === "number" || (typeof body.code === "string" && /^\d+$/.test(body.code))
        ? String(body.code) : "unknown";
      const hint = code === "301" ? "Collection failed. This does not mean the item is absent."
        : code === "302" || code === "303" ? "Account or rate limit reached." : "Inspect the retained provider response.";
      return rejection("Just One API returned code " + code + ". " + hint + " No retry or provider switch was made.");
    }
    let data = body.data;
    if (typeof data === "string" && /^\s*(?:\{|\[)/.test(data)) {
      try { data = parseProviderJson(data); } catch { /* The original is still available for inspection. */ }
    }
    const id = body.requestId ?? body.request_id;
    return {
      ok: true as const, payload: { ...body, data }, httpStatus: status, durationMs,
      requestId: typeof id === "string" ? id : requestId ?? null,
    };
  });
}
