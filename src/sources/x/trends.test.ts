import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Effect, Layer } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { FreeHttp, makeFreeClient, makePaidClient, PaidHttp } from "../../core/http.ts";
import { executeAction, type ActionContext } from "../../core/plugin.ts";
import { readX } from "../../ui/evidence/x.ts";
import { MAX_COUNT_PAGES } from "./api-client.ts";
import { xExploreAction } from "./explore.ts";
import { XCountPostsSchema, xCountPostsAction } from "./search.ts";

function fixture(pages: unknown[]) {
  const calls: URL[] = [];
  const originals: unknown[] = [];
  const provider = HttpClient.make((req) =>
    Effect.sync(() => {
      const page = pages[calls.length];
      calls.push(new URL(req.url));
      const response = page instanceof Response ? page : Response.json(page);
      return HttpClientResponse.fromWeb(req, response);
    }),
  );
  const http = Layer.mergeAll(
    Layer.succeed(PaidHttp, makePaidClient(provider, { resolveDns: false })),
    Layer.succeed(FreeHttp, makeFreeClient(provider, { resolveDns: false, retries: 0 })),
  );
  const ctx: ActionContext = {
    digId: "trend-test",
    project: "/tmp",
    signal: new AbortController().signal,
    keep: (_label, _status, body) => originals.push(body),
    progress: () => {},
  };
  return {
    calls,
    originals,
    counts: (args: typeof XCountPostsSchema.Type) =>
      Effect.runPromise(executeAction(xCountPostsAction, args, ctx).pipe(Effect.provide(http))),
    trends: (woeid: number) =>
      Effect.runPromise(executeAction(xExploreAction, { kind: "trends", woeid }, ctx).pipe(Effect.provide(http))),
  };
}

const at = (time: string) => `2025-01-01T${time}:00Z`;
const row = (start: string, end: string, tweet_count: number) => ({ start: at(start), end: at(end), tweet_count });
const hourly = { query: "(release OR demo) -is:retweet", archive: true, granularity: "hour" } as const;

describe("X trend evidence", () => {
  const previous = process.env.X_BEARER_TOKEN;
  before(() => { process.env.X_BEARER_TOKEN = "offline-test-only"; });
  after(() => {
    if (previous === undefined) delete process.env.X_BEARER_TOKEN;
    else process.env.X_BEARER_TOKEN = previous;
  });

  it("orders pages chronologically and labels shortened intervals without treating valid edges as missing data", async () => {
    const pages = [
      { data: [row("02:00", "03:00", 9), row("03:00", "03:12", 2)], meta: { total_tweet_count: 11, next_token: "older" } },
      {
        data: [{ start: at("00:30"), end: at("01:00"), post_count: 4 }, row("01:00", "02:00", 5)],
        meta: { total_post_count: 9 },
      },
    ];
    const mock = fixture(pages);
    const result = await mock.counts({ ...hourly, start_time: at("00:30"), end_time: at("03:12") });
    assert.equal(result.status, "success");
    assert.equal(result.details?.total, 20);
    assert.equal(result.details?.partialIntervals, 2);
    assert.equal(result.details?.cost, null);
    assert.equal(mock.calls.length, 2);
    assert.equal(mock.calls[1].searchParams.get("next_token"), "older");
    assert.equal(mock.calls[1].searchParams.get("query"), hourly.query);
    assert.deepEqual(mock.originals, pages);
    assert.match(result.text, /00:30:00Z, .*01:00:00Z\): 4 \(partial interval\)/);
    assert.match(result.text, /03:00:00Z, .*03:12:00Z\): 2 \(partial interval\)/);
    const preview = readX({ tool: "x_count_posts", source: "x", status: result.status, args: hourly }, mock.originals);
    assert.match(preview.items[0].title, /00:30:00Z, .*01:00:00Z.*partial interval/);
    assert.match(preview.result!, /20 posts/);
    assert.ok(result.text.indexOf("): 5") < result.text.indexOf("): 9"));
  });

  it("stops on a repeated token and excludes duplicate, overlapping and malformed rows from the subtotal", async () => {
    const mock = fixture([
      { data: [row("02:00", "03:00", 4)], meta: { next_token: "repeat" } },
      {
        data: [
          row("00:00", "01:00", 3), row("00:30", "01:15", 5), row("02:00", "03:00", 4),
          row("01:00", "02:00", -1), row("02:00", "01:00", 2), null,
        ],
        meta: { next_token: "repeat", total_tweet_count: 50 },
      },
    ]);
    const result = await mock.counts({ ...hourly, start_time: at("00:00") });
    assert.equal(mock.calls.length, 2);
    assert.equal(result.status, "partial");
    assert.equal(result.details?.total, 7);
    const preview = readX({ tool: "x_count_posts", source: "x", status: result.status, args: hourly }, mock.originals);
    assert.match(preview.result!, /partial subtotal of 7 posts/);
    assert.deepEqual(preview.items.map((item) => item.count), [3, 4]);
    assert.equal(result.details?.buckets, 2);
    assert.equal(result.details?.cost, null);
    assert.match(result.text, /partial subtotal/);
    assert.match(result.text, /repeated a pagination token/);
    assert.match(result.text, /duplicate or overlapping/);
    assert.match(result.text, /invalid count buckets/);
    assert.match(result.text, /gaps/);
    assert.match(result.text, /total disagrees/);
  });

  it("reports a missing edge or failed page, and keeps malformed responses distinct from genuine zero counts", async () => {
    const withBounds = { ...hourly, start_time: at("00:00"), end_time: at("02:00") };
    const shortened = await fixture([{ data: [row("01:00", "02:00", 1)] }]).counts(withBounds);
    assert.equal(shortened.status, "partial");
    assert.match(shortened.text, /full requested window/);
    const mock = fixture([
      { data: [row("01:00", "02:00", 0)], meta: { next_token: "older" } },
      new Response("unavailable", { status: 503 }),
    ]);
    const result = await mock.counts(withBounds);
    assert.equal(result.status, "partial");
    assert.match(result.text, /503/);
    assert.equal(mock.calls.length, 2);
    for (const body of [{ data: [{}] }, { data: [] }, { data: "unknown" }]) {
      const invalid = await fixture([body]).counts({ query: "sample" });
      assert.equal(invalid.status, "failed");
      assert.equal(invalid.details?.total, undefined);
      assert.equal(invalid.details?.cost, null);
    }
    const zero = await fixture([{ meta: { total_tweet_count: 0 } }]).counts({ query: "sample" });
    assert.equal(zero.status, "empty");
    const empty = await fixture([{ data: [row("00:00", "01:00", 0)] }]).counts({ query: "sample" });
    assert.equal(empty.status, "empty");
    assert.equal(empty.details?.total, 0);
  });

  it("stops at the existing page cap and shows both ends of long series", async () => {
    const minute = (i: number) => new Date(Date.parse(at("00:00")) + i * 60_000).toISOString();
    const pages = Array.from({ length: MAX_COUNT_PAGES }, (_, i) => ({
      data: Array.from({ length: 100 }, (_, j) => {
        const n = (MAX_COUNT_PAGES - 1 - i) * 100 + j;
        return { start: minute(n), end: minute(n + 1), post_count: 1 };
      }),
      meta: { next_token: `page-${i + 1}` },
    }));
    const mock = fixture(pages);
    const result = await mock.counts({ ...hourly, start_time: at("00:00"), granularity: "minute" });
    assert.equal(mock.calls.length, MAX_COUNT_PAGES);
    assert.equal(result.status, "partial");
    assert.equal(result.details?.total, MAX_COUNT_PAGES * 100);
    assert.match(result.text, /more buckets available/);
    assert.match(result.text, /intermediate buckets omitted/);
    assert.match(result.text, /00:00:00Z, .*00:01:00Z/);
    assert.ok(result.text.includes(minute(MAX_COUNT_PAGES * 100).replace(".000Z", "Z")));
  });

  it("refuses malformed or inverted count windows and web-only operators before sending anything", async () => {
    const mock = fixture([]);
    for (const args of [
      { start_time: "2025-02-30T00:00:00Z" },
      { start_time: at("01:00"), end_time: at("00:00") },
      { start_time: at("01:00"), end_time: "not a date" },
      { start_time: at("01:00"), query: "demo min_faves:5" },
    ]) {
      const result = await mock.counts({ ...hourly, ...args });
      assert.equal(result.status, "failed");
      assert.deepEqual(result.details?.cost, []);
    }
    assert.equal(mock.calls.length, 0);
  });

  it("identifies the returned location and explains trend counts, suppression and mismatched places", async () => {
    const sample = {
      data: [{ trend_name: "Example", tweet_count: 1800 }, { trend_name: "Uncounted" }],
      meta: { location: { woeid: 123, name: "Example City" } },
    };
    const mock = fixture([sample, sample]);
    const result = await mock.trends(123);
    assert.equal(result.status, "success");
    assert.equal(result.details?.cost, null);
    assert.match(result.text, /Example City \(WOEID 123\)/);
    assert.match(result.text, /reposts.*24 hours/);
    assert.match(result.text, /omitted below 1,000/);
    assert.match(result.text, /Uncounted — count unavailable/);
    const mismatch = await mock.trends(456);
    assert.equal(mismatch.status, "failed");
    assert.match(mismatch.text, /requested WOEID 456/);
  });
});
