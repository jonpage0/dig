import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Effect, Layer } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as SqlClient from "effect/sql/SqlClient";
import { FreeHttp, PaidHttp, makeFreeClient, makePaidClient } from "../core/http.ts";
import { bootDigRuntime } from "../core/runtime.ts";
import { ConfigService } from "../core/config.ts";
import { LibraryService } from "../core/library.ts";
import { ExecutionService } from "../core/workflow.ts";
import { freeActionNames } from "../core/plugin.ts";
import { readCompleteFile, searchLibrary } from "../frontend/api/client.ts";
import { toolHistory } from "../ui/usage.ts";
import { ACCOUNTS, SOURCES } from "../sources/index.ts";
import { serve } from "./daemon.ts";

const report = (summary: string) => [
  "```yaml", "source_card:", "  status: complete", "```", "# Test report", "## Summary", summary,
  "## Evidence Highlights", "One original.", "## Needs Follow-Up", "Recheck the date.",
  "## Negative Evidence (when relevant)", "None.",
].join("\n");

test("research discovery, paid admission and evidence readback over the local service", async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), "dig-research-"));
  const nativeFetch = globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = nativeFetch;
    await rm(tmp, { recursive: true, force: true });
  });
  await writeFile(join(tmp, "keys.env"),
    "EXA_API_KEY=exa-test-placeholder\nXAI_API_KEY=xai-test-placeholder\nDATAFORSEO_USERNAME=test\nDATAFORSEO_PASSWORD=testpass\n",
    { mode: 0o600 });
  await writeFile(join(tmp, "config.toml"),
    '[sources]\nenabled = ["exa", "fl-ahca", "x", "dataforseo"]\n[spend]\ndig_ceiling_usd = 0.01\nmax_unknown_calls = 1\n');
  let hits = 0;
  const taskId = "12345678-1234-1234-1234-123456789abc";
  const taskPath = "serp/google/search_by_image";
  const reads: string[] = [];
  const streams: string[] = [];
  const picture = await readFile(join(process.cwd(), "assets", "icon.png"));
  const provider = HttpClient.make((request) => Effect.gen(function* () {
    if (new URL(request.url).hostname === "pbs.twimg.com") {
      return HttpClientResponse.fromWeb(request, new Response(new Uint8Array(picture), {
        headers: { "content-type": "image/png" },
      }));
    }
    if (new URL(request.url).hostname === "api.dataforseo.com") {
      reads.push(request.method);
      const status_code = request.method === "POST" ? 20100 : reads.length === 2 ? 40602 : 20000;
      const result = status_code === 20000 ? [{ items: [{ title: "Recovered" }] }] : null;
      return HttpClientResponse.fromWeb(request, Response.json({
        status_code: 20000, cost: 0.01, tasks: [{ id: taskId, status_code, cost: 0.01, result }],
      }));
    }
    if (new URL(request.url).pathname.startsWith("/v1/responses")) {
      streams.push(request.method);
      const response = {
        id: "resp_sample", status: streams.length === 2 ? "in_progress" : "completed",
        output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "Found a release." }] }],
        usage: { total_tokens: 25, cost_in_usd_ticks: 100_000_000 },
      };
      return HttpClientResponse.fromWeb(request, Response.json(response));
    }
    hits++;
    yield* Effect.sleep("100 millis");
    return HttpClientResponse.fromWeb(request, Response.json({ results: [], costDollars: { total: 0.01 } }));
  }));
  const runtime = await bootDigRuntime({
    stateDir: tmp, plugins: SOURCES, accounts: ACCOUNTS, loadKeys: false,
    httpLayer: Layer.mergeAll(
      Layer.succeed(PaidHttp, makePaidClient(provider, { resolveDns: false })),
      Layer.succeed(FreeHttp, makeFreeClient(provider, { resolveDns: false, retries: 0 })),
    ),
  });
  const service = await serve({ state: tmp, port: 0, runtime, handleSignals: false,
    env: { ...process.env, DIG_STATE_DIR: tmp } });
  const { origin, token } = service;
  const client = new Client({ name: "dig-test", version: "1.0.0" },
    { capabilities: {}, versionNegotiation: { mode: { pin: "2026-07-28" } } });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(origin + "/mcp"),
      { authProvider: { token: async () => token } }));
    const call = async (name: string, args: Record<string, unknown>) => {
      const response = await client.callTool({ name, arguments: args });
      assert.ok(!response.isError, JSON.stringify(response.content));
      return response.structuredContent as Record<string, unknown>;
    };
    const start = async (question: string) => (await call("dig_start", { project: tmp, question })).dig as string;
    const dig = await start("Archive example");
    const search = (query: string, args = {}) => client.callTool({
      name: "exa", arguments: { dig, action: "exa_search", args: { query, ...args } },
    });
    const receipts = async (filters = {}) => await call("library_receipts", { dig, ...filters }) as {
      calls: Array<{ id: string; rawFile: string | null; cost: unknown }>;
      total: number; nextOffset: number | null;
    };

    await t.test("typos fail before dispatch and local validation consumes no unknown allowance", async () => {
      const bad = await search("narrow", { include_domains: ["example.org"] });
      assert.equal(bad.isError, true);
      assert.match(JSON.stringify(bad.content), /include_domains/);
      assert.match(JSON.stringify(bad.content), /includeDomains/);
      const county = await client.callTool({ name: "fl_ahca", arguments: {
        dig, action: "fl_ahca_facilities", args: {
          setting: "outpatient", year: 2025, procedure: "12345", facilityCounty: "Example",
        },
      } });
      assert.equal(county.isError, true);
      assert.match(JSON.stringify(county.content), /facilityCounty/);
      assert.equal((await receipts()).total, 0);
      const local = await search("invalid combination", { type: "lite", summary: true });
      assert.equal(local.isError, true);
      assert.deepEqual((await receipts()).calls[0].cost, []);
      assert.equal(hits, 0);
    });

    await t.test("distinct parallel requests share a ceiling and identical requests share a result", async () => {
      const calls = await Promise.all(["first", "second", "third"].map((query) => search(query)));
      assert.equal(calls.filter((result) => result.isError).length, 2);
      for (const result of calls.filter((result) => result.isError)) {
        assert.match(JSON.stringify(result.content), /spending ceiling/);
      }
      const accepted = ["first", "second", "third"][calls.findIndex((result) => !result.isError)];
      assert.ok(!(await search(accepted)).isError);
      assert.equal(hits, 1);
      const same = await start("Identical capped calls");
      const request = { name: "exa", arguments: { dig: same, action: "exa_search", args: { query: "same" } } };
      const copies = await Promise.all([client.callTool(request), client.callTool(request)]);
      assert.ok(copies.every((copy) => !copy.isError));
      assert.equal(hits, 2);
    });

    await t.test("post-append recovery reattaches the existing receipt exactly once", async () => {
      const before = await receipts({ status: "empty" });
      assert.equal(before.total, 1);
      const id = before.calls[0].id;
      await runtime.runPromise(Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const exec = yield* ExecutionService;
        yield* sql`UPDATE paid_call_ledger SET status = 'dispatched', receipt_id = NULL,
          outcome_json = NULL, finished_at = NULL, cost_json = NULL WHERE receipt_id = ${id}`;
        assert.equal(yield* exec.recoverCrashedCalls(), 1);
        assert.equal(yield* exec.recoverCrashedCalls(), 0);
        const rows = yield* sql`SELECT status, receipt_id FROM paid_call_ledger WHERE receipt_id = ${id}`;
        assert.equal(rows[0].status, "completed");
      }));
      assert.equal(hits, 2);
      assert.equal((await receipts()).total, 2);
      assert.deepEqual(await receipts({ id }), before);
    });

    const save = async (summary: string, supersedes?: string) =>
      call("research_save", { dig, source: "exa", content: report(summary), supersedes });
    await t.test("pass labels do not rebill a Grok search and free recovery polls fetch current status", async () => {
      const research = await start("Grok deduplication");
      const grok = async (args: Record<string, string>) => {
        const response = await client.callTool({ name: "x", arguments: {
          dig: research, action: "xsearch", args: { query: "latest releases", ...args },
        } });
        assert.ok(!response.isError, JSON.stringify(response.content));
        return JSON.stringify(response.content);
      };
      assert.match(await grok({ passLabel: "first" }), /Found a release/);
      assert.match(await grok({ passLabel: "renamed" }), /identical call/);
      assert.match(await grok({ recoverResponseId: "resp_sample" }), /running/);
      assert.match(await grok({ recoverResponseId: "resp_sample" }), /Found a release/);
      assert.deepEqual(streams, ["POST", "GET", "GET"]);
      await runtime.runPromise(Effect.gen(function* () {
        const lib = yield* LibraryService;
        const study = yield* lib.resolveHandle(research);
        const history = (yield* lib.toolHistory()).find(row => row.tool === "xsearch")!;
        const cli = toolHistory(yield* lib.readDigCalls(study))[0];
        assert.equal(history.pricedCalls, 1);
        assert.equal(cli.freeCalls, 2);
        assert.deepEqual(cli.typicalCost, history.typicalCost);
        assert.equal(cli.pricedCalls, 1);
        assert.ok((history.typicalCost?.[0]?.amount ?? 0) > 0);
      }));
    });
    await t.test("X photos reach MCP as pixels, while the original keeps only a note", async () => {
      const study = await start("Direct image read");
      const result = await client.callTool({ name: "x", arguments: {
        dig: study, action: "x_images", args: { images: ["https://pbs.twimg.com/media/photo.png"] },
      } });
      assert.ok(!result.isError);
      assert.equal(result.structuredContent, undefined);
      const images = (result.content as { type: string; mimeType?: string; data?: string }[]).filter(c => c.type === "image");
      assert.deepEqual(images, [{ type: "image", mimeType: "image/png", data: picture.toString("base64") }]);
      const page = await call("library_receipts", { dig: study }) as { calls: Array<{ rawFile: string; cost: unknown }> };
      assert.deepEqual(page.calls[0].cost, []);
      const original = await call("library_read", { file: page.calls[0].rawFile });
      assert.match(String(original.text), /picture not retained/);
      assert.ok(!String(original.text).includes(picture.toString("base64").slice(0, 100)));
    });
    const first = await save("Obsoleteexample");
    const latest = await save("Currentexample", "exa.md");
    await t.test("discovery and receipt pages agree with full cards, even for corrected reports", async () => {
      assert.equal((await call("library_list", { query: "Obsoleteexample" })).total, 0);
      const options = { query: "Currentexample", project: tmp, source: "exa" };
      const cards = (await call("library_list", { ...options, compact: true })).items as Record<string, unknown>[];
      assert.equal(cards.length, 1);
      assert.equal(cards[0].dig, dig);
      assert.equal(cards[0].callCount, 2);
      assert.equal(cards[0].reportCount, 1);
      assert.equal("calls" in cards[0], false);
      const detail = await call("library_detail", { dig });
      assert.deepEqual(detail.reports, [latest.file]);
      assert.equal("calls" in detail, false);
      const reports = detail.reportDetails as Record<string, unknown>[];
      assert.equal(reports.find((entry) => entry.file === first.file)?.superseded, true);
      assert.equal(reports.find((entry) => entry.file === latest.file)?.followUp, "Recheck the date.");
      const full = (await call("library_list", options)).items as Record<string, unknown>[];
      const one = await receipts({ limit: 1, tool: "exa_search" });
      assert.equal(one.nextOffset, 1);
      const two = await receipts({ offset: one.nextOffset, source: "exa" });
      assert.equal(two.nextOffset, null);
      assert.deepEqual([...one.calls, ...two.calls], full[0].calls);
      assert.ok(two.calls[0].rawFile);
      const original = await call("library_read", { file: two.calls[0].rawFile });
      assert.equal(JSON.parse(String(original.text)).tool, "exa_search");
    });

    await t.test("text-only hosts can discover and page through evidence without another provider request", async () => {
      const previous = await receipts();
      const before = hits;
      const textRead = async <T>(name: string, args: Record<string, unknown>) => {
        const result = await client.callTool({ name, arguments: { ...args, asText: true } });
        assert.ok(!result.isError);
        const [block] = result.content as { text: string }[];
        const value = JSON.parse(block.text);
        assert.deepEqual(value, result.structuredContent);
        return value as T;
      };
      const list = await textRead<{ items: { dig: string }[] }>("library_list", { compact: true, query: "Currentexample" });
      assert.equal(list.items[0].dig, dig);
      const detail = await textRead<{ reports: string[] }>("library_detail", { dig });
      const search = await textRead<{ hits: { file: string }[] }>("library_search", { query: "Currentexample", mode: "keyword" });
      const info = await textRead<{ sources: { enabled: boolean }[] }>("source_info", { source: "exa" });
      assert.equal(detail.reports[0], latest.file);
      assert.equal(search.hits[0].file, latest.file);
      assert.ok(info.sources[0].enabled);
      const calls = await textRead<{ calls: { rawFile: string }[] }>("library_receipts", { dig, limit: 1, offset: 1 });
      const file = calls.calls[0].rawFile;
      const read = async (args: Record<string, unknown>) => {
        const result = await client.callTool({ name: "library_read", arguments: { file, ...args } });
        assert.ok(!result.isError);
        return (result.content as { text: string }[])[0].text;
      };
      assert.doesNotMatch(await read({}), /"responses"/);
      const part = await read({ asText: true, limit: 32 });
      assert.match(part, /continue at offset 32/);
      const rest = await read({ asText: true, offset: 32 });
      const body = (page: string) => page.slice(page.indexOf("\n\n") + 2);
      assert.equal(JSON.parse(body(part) + body(rest)).tool, "exa_search");
      assert.deepEqual(await receipts(), previous);
      assert.equal(hits, before);
    });

    await t.test("search intersects scopes and retains terms after the 32nd unique word", async () => {
      const other = join(tmp, "other");
      await mkdir(other);
      const find = async (query: string, filters = {}) =>
        (await call("library_search", { dig, query, mode: "keyword", ...filters })).hits as unknown[];
      assert.deepEqual(await find("Currentexample", { project: other }), []);
      assert.deepEqual(await find("Obsoleteexample"), []);
      assert.equal((await find("Obsoleteexample", { include_superseded: true })).length, 1);
      const prefix = Array.from({ length: 32 }, (_, n) => "unmatched" + n).join(" ");
      assert.equal((await find(prefix + " Currentexample", { project: tmp })).length, 1);
    });

    await t.test("local X discovery follows direct parent IDs across receipts without another provider request", async () => {
      const study = await start("New release questions");
      const seed = { id: "101", text: "@author Orchid release when?", author_id: "1",
        entities: { mentions: [{ username: "author" }] }, public_metrics: { like_count: 0 } };
      const direct = { id: "102", text: "@reader Tomorrow.", author_id: "2",
        referenced_posts: [{ id: "101", type: "replied_to" }] };
      const record = (body: unknown) => runtime.runPromise(Effect.gen(function* () {
        const lib = yield* LibraryService;
        return yield* lib.recordCall({
          dig: yield* lib.resolveHandle(study), tool: "x_search_posts", source: "x", args: {},
          at: new Date().toISOString(), ms: 120, status: "success", cost: [{ amount: 1, unit: "X post reads" }],
          responses: [{ label: "search", status: 200, body }],
        });
      }));
      const look = { dig: study, author: "@AUTHOR", query: "Orchid release" };
      const hitsBefore = hits;
      const first = await record({ data: [seed], includes: { users: [{ id: "1", username: "reader" }] } });
      const candidates = await call("library_x_posts", look);
      const textPosts = await client.callTool({ name: "library_x_posts", arguments: { ...look, asText: true } });
      assert.deepEqual(JSON.parse((textPosts.content as { text: string }[])[0].text), candidates);
      assert.equal(candidates.total, 0);
      assert.match(JSON.stringify(candidates.followUp), /from:author \(in_reply_to_tweet_id:101\)/);
      const second = await record({ data: [direct], includes: { users: [{ id: "2", username: "author" }] } });
      const before = await call("library_receipts", { dig: study });
      const result = await call("library_x_posts", look);
      assert.equal(result.total, 1);
      assert.equal(result.followUp, undefined);
      const [match] = result.matches as Array<{ id: string; via: string; original: { receipt: string; read: Record<string, unknown> } }>;
      assert.equal(match.via, "replied_to");
      assert.equal(match.id, direct.id);
      assert.equal(match.original.receipt, second.id);
      assert.equal(JSON.parse(String((await call("library_read", match.original.read)).text)).text, direct.text);
      const [question] = result.context as Array<{ id: string; original: { receipt: string } }>;
      assert.equal(question.id, seed.id);
      assert.equal(question.original.receipt, first.id);
      assert.equal((await call("library_x_posts", { ...look, receipt: first.id })).total, 0);
      assert.equal((await call("library_x_posts", { ...look, dig })).total, 0);
      assert.deepEqual(await call("library_receipts", { dig: study }), before);
      assert.equal(hits, hitsBefore);
    });

    await t.test("default browser search and multi-page originals use the client and HTTP API end to end", async () => {
      const open = await fetch(origin + "/open", {
        method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: "{}",
      });
      const session = await fetch((await open.json()).address, { redirect: "manual" });
      const cookie = session.headers.get("set-cookie")!.split(";")[0];
      globalThis.fetch = (input, init) => {
        if (typeof input !== "string" || !input.startsWith("/api/")) return nativeFetch(input, init);
        return nativeFetch(origin + input, { ...init, headers: { ...init?.headers, cookie, origin } });
      };
      const result = await searchLibrary({ query: "Currentexample", mode: "auto" });
      assert.equal(result.status, "complete");
      assert.equal(result.mode_used, "keyword");
      assert.equal(result.hits.length, 1);
      const file = (await receipts({ status: "empty" })).calls[0].rawFile!;
      const long = JSON.stringify({ text: "x".repeat(999_990) + "🌿".repeat(250_000), ending: "complete" });
      await writeFile(join(tmp, "library", file), long);
      const loaded = await readCompleteFile(file);
      assert.equal(loaded, long);
      assert.equal(JSON.parse(loaded).ending, "complete");
    });

    await t.test("a paid task can be collected at its ceiling and a pending GET does not hide the final result", async () => {
      const study = await start("Catalog image");
      const invoke = (args: Record<string, unknown>) => client.callTool({
        name: "dataforseo", arguments: { dig: study, action: "dataforseo_request", args },
      });
      const submit = { path: taskPath + "/task_post", tasks: [{ image_url: "https://example.com/a.jpg" }] };
      const collect = { path: taskPath + "/task_get/advanced/" + taskId };
      assert.match(JSON.stringify((await invoke(submit)).content), /20100/);
      assert.match(JSON.stringify((await invoke(collect)).content), /40602/);
      const result = await invoke(collect);
      assert.match(JSON.stringify(result.content), /Recovered/);
      assert.match(JSON.stringify(result.content), /cost: free/);
      assert.match(JSON.stringify((await invoke({ ...submit, tasks: [{ image_url: "https://example.com/b.jpg" }] })).content), /spending ceiling/);
      assert.deepEqual(reads, ["POST", "GET", "GET"]);
      const detail = await call("library_detail", { dig: study });
      assert.deepEqual(detail.cost, { byUnit: { USD: 0.01 }, freeCalls: 2, unknownCalls: 0 });
      await runtime.runPromise(Effect.gen(function* () {
        const lib = yield* LibraryService;
        const server = (yield* lib.toolHistory()).find((r) => r.tool === "dataforseo_request")!;
        const raw = yield* lib.readDigCalls(yield* lib.resolveHandle(study));
        const cli = toolHistory(raw)[0];
        assert.equal(cli.freeCalls, 2);
        assert.equal(cli.unknownCalls, 0);
        for (const row of [server, cli]) {
          assert.equal(row.pricedCalls, 1);
          assert.deepEqual(row.typicalCost, [{ amount: 0.01, unit: "USD" }]);
        }
      }));
    });

    await t.test("equivalent paid submissions share a single dispatch, including concurrent aliases", async () => {
      const study = await start("Task identity");
      const invoke = (args: Record<string, unknown>) => client.callTool({
        name: "dataforseo", arguments: { dig: study, action: "dataforseo_request", args },
      });
      const post = { path: taskPath + "/task_post", tasks: [{ image_url: "https://example.com/1.jpg" }] };
      const before = reads.length;
      const results = await Promise.all([
        invoke(post),
        invoke({ ...post, path: "/v3/" + post.path + "/", method: "POST" }),
      ]);
      for (const r of results) assert.ok(!r.isError, JSON.stringify(r.content));
      const reused = await invoke({ ...post, path: "https://api.dataforseo.com/v3/" + post.path, sandbox: false });
      assert.match(JSON.stringify(reused.content), /identical call/);
      assert.equal((await invoke({ ...post, tasks: [{ image_url: "https://example.com/2.jpg" }] })).isError, true);
      assert.deepEqual(reads.slice(before), ["POST"]);
      assert.equal((await call("library_receipts", { dig: study })).total, 1);
      const ready = { path: taskPath + "/tasks_ready" };
      for (const args of [ready, { ...ready, method: "GET" }]) {
        assert.match(JSON.stringify((await invoke(args)).content), /cost: free/);
      }
      assert.deepEqual(reads.slice(before), ["POST", "GET", "GET"]);
      assert.equal((await invoke({ ...ready, tasks: [{}] })).isError, true);
      assert.equal((await invoke({ path: "another/tasks_ready" })).isError, true);
    });

    await t.test("free searches cannot set the price of a metered paper search", async () => {
      const handle = await start("Paper price samples");
      await runtime.runPromise(Effect.gen(function* () {
        const lib = yield* LibraryService;
        const exec = yield* ExecutionService;
        const cfg = yield* (yield* ConfigService).load();
        const dig = yield* lib.resolveHandle(handle);
        const tool = "papers_multi_search";
        const check = () => exec.checkSpendGate({
          config: { ...cfg, spend: { ...cfg.spend, ask_above_usd: 0.001 } },
          dig, actionName: tool, sourceLabel: "Papers", args: { sources: ["openalex"], query: "cost" },
        });
        for (const source of ["arxiv", "crossref", "openalex"]) {
          yield* lib.recordCall({
            dig, tool, source: "papers", args: { sources: [source], query: "sample" },
            at: new Date().toISOString(), status: "success", ms: 1, responses: [],
            cost: source === "openalex" ? [{ amount: 0.001, unit: "USD" }] : [],
          });
          assert.equal((yield* check()).allow, false);
        }
        const history = (yield* lib.toolHistory()).find(row => row.tool === tool)!;
        const reads = yield* lib.readDigCalls(dig);
        const cli = toolHistory(reads)[0];
        assert.equal(history.pricedCalls, 1);
        assert.deepEqual(history.typicalCost, [{ unit: "USD", amount: 0.001 }]);
        assert.deepEqual(cli.typicalCost, history.typicalCost);
        assert.equal(cli.freeCalls, 2);
        assert.equal(cli.unknownCalls, 0);
        const local = { ...reads[0], source: "exa", tool: "exa_search", attempts: 0, status: "failed", cost: [] };
        const [estimate] = toolHistory([local, local, { ...reads[2], source: "exa", tool: "exa_search" }]);
        assert.equal(estimate.pricedCalls, 1);
        assert.equal(estimate.failed, 2);
        const [free] = toolHistory([{ ...reads[0], tool: "x_images" }], {}, freeActionNames(SOURCES));
        assert.deepEqual(free.typicalCost, []);
      }));
    });

    await t.test("legacy task cost echoes are corrected in lists and spend without changing the receipt log", async () => {
      const study = await start("Historical task receipts");
      const read = { path: `/v3/${taskPath}/task_get/advanced/${taskId}`, method: "GET" };
      const folder = join(tmp, "library", study.split("/")[0], "sessions", study.split("/")[1]);
      await mkdir(folder, { recursive: true });
      const log = join(folder, "calls.jsonl");
      const original = [
        { args: { path: taskPath + "/task_post", method: "POST" }, amount: 0.0048 },
        { args: read, amount: 0.0012 }, { args: read, amount: 0.0012 },
        { args: { path: "another/live" }, amount: 0.0012 },
      ].map(({ args, amount }, n) => JSON.stringify({
        id: "historical-" + n, source: "dataforseo", tool: "dataforseo_request", at: new Date().toISOString(),
        status: "success", ms: 1, dig: study.split("/")[1], args, cost: [{ unit: "USD", amount }],
      })).join("\n") + "\n";
      const historyUsd = async () => {
        const catalog = await call("source_info", { source: "dataforseo" }) as {
          sources: Array<{ history: Array<{ tool: string; totalCost: { byUnit: Record<string, number> } }> }>;
        };
        return catalog.sources[0].history.find(row => row.tool === "dataforseo_request")?.totalCost.byUnit.USD ?? 0;
      };
      const before = await historyUsd();
      await writeFile(log, original);
      const expected = { byUnit: { USD: 0.0048 + 0.0012 }, freeCalls: 2, unknownCalls: 0 };
      assert.ok(Math.abs(await historyUsd() - before - expected.byUnit.USD) < 1e-10);
      assert.deepEqual((await call("library_detail", { dig: study })).cost, expected);
      assert.deepEqual((await call("library_detail", { dig: study })).cost, expected);
      const billed = await call("library_receipts", { dig: study }) as { calls: {cost: unknown}[] };
      assert.equal(billed.calls.filter(c => Array.isArray(c.cost) && !c.cost.length).length, 2);
      await runtime.runPromise(Effect.gen(function* () {
        const lib = yield* LibraryService;
        const resolved = yield* lib.resolveHandle(study);
        assert.deepEqual(yield* lib.digSpend(resolved), { calls: 4, ...expected });
      }));
      assert.equal(await readFile(log, "utf8"), original);
    });

    await t.test("a warm list writes no index rows and picks up external edits and removals", async () => {
      const changes = () => runtime.runPromise(Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        return (yield* sql<{ n: number }>`SELECT total_changes() AS n`)[0].n;
      }));
      const list = (query: string) => call("library_list", { query, compact: true });
      await list("Currentexample");
      const before = await changes();
      assert.equal((await list("Currentexample")).total, 1);
      assert.equal(await changes(), before);
      const path = String(latest.path);
      const original = await readFile(path, "utf8");
      await writeFile(path, original.replace("Currentexample", "Changedexample"));
      assert.equal((await list("Currentexample")).total, 0);
      assert.equal((await list("Changedexample")).total, 1);
      await rm(path);
      assert.equal((await list("Obsoleteexample")).total, 1);
      await rm(join(tmp, "library", dig.split("/")[0], "sessions", dig.split("/")[1], "calls.jsonl"));
      assert.equal((await receipts()).total, 0);
    });
  } finally {
    await client.close();
    await service.stop("test cleanup");
  }
});
