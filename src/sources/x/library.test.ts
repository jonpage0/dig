import assert from "node:assert/strict";
import { test } from "node:test";
import type { Receipt } from "../../core/library.ts";
import { retainedXPosts } from "./library.ts";

const dig = "project/study";
const question = (id: string) => ({
  id, text: "@builder Does it support new formats?", author_id: "12",
  entities: { mentions: [{ username: "builder" }] }, public_metrics: { like_count: 0 },
});

function fixture() {
  const receipts: Receipt[] = [];
  const originals = new Map<string, string>();
  const add = (bodies: object[], options: { compact?: boolean; tool?: string; status?: string } = {}) => {
    const id = "item-" + receipts.length;
    const tool = options.tool ?? "x_search_posts";
    const file = `project/sessions/study/raw/${id}.json`;
    const at = new Date(receipts.length * 1000).toISOString();
    receipts.push({ tool, source: "x", at, ms: 5, id, rawFile: file, cost: null, status: options.status ?? "success" });
    originals.set(file, JSON.stringify({
      tool, at, responses: bodies.map((body) => ({ status: 200, label: "public", body })),
    }, null, options.compact ? 0 : 2));
    return file;
  };
  const search = (filters: Omit<Parameters<typeof retainedXPosts>[0], "dig">) =>
    retainedXPosts({ dig, ...filters }, receipts, async (file, limit) => {
      const text = originals.get(file);
      if (!text) throw new Error("Missing");
      return { file, path: file, text: text.slice(0, limit), offset: 0, nextOffset: null, totalCharacters: text.length };
    });
  return { originals, receipts, add, search };
}

test("lookup finds expansion-only Articles by content or URL and carries exact object ranges across archive formats", async () => {
  for (const compact of [true, false]) {
    const f = fixture();
    const article = { id: "123", author_id: "23", article: {
      title: "An early experiment", plain_text: "🌱".repeat(1300) + " proof of layout",
      entities: { urls: [{ text: "https://example.org/feature" }] },
    } };
    const body = {
      data: [{ id: "456", text: "Here it is", referenced_tweets: [{ id: "123", type: "quoted" }] }],
      includes: { tweets: [article], users: [{ id: "23", username: "author" }] },
    };
    const file = f.add([body, body], { compact });
    const results = await f.search({ query: "PROOF layout", author: "author" });
    assert.equal(results.total, 1);
    const match = results.matches[0];
    assert.match(match.text, /proof of layout/);
    assert.equal(match.original.location, "expansion");
    assert.equal(match.original.pointer, "/responses/1/body/includes/tweets/0");
    const original = f.originals.get(file)!;
    const offset = match.original.read.offset!;
    assert.ok(offset > original.length / 2);
    assert.deepEqual(JSON.parse(original.slice(offset, match.original.endOffset)), article);
    assert.deepEqual((await f.search({ query: "example.org/feature" })).matches.map((m) => m.via).sort(), ["post", "quoted"]);
  }
});

test("references stay one hop deep, siblings are excluded, and missing parents are explicit", async () => {
  const f = fixture();
  f.add([{ data: [
    { id: "1", text: "First", conversation_id: "1" },
    { id: "2", text: "Question", conversation_id: "1", referenced_posts: [{ type: "replied_to", id: "1" }] },
    { id: "3", text: "Sibling", conversation_id: "1", referenced_posts: [{ type: "replied_to", id: "1" }] },
    { id: "4", text: "Direct", conversation_id: "1", referenced_posts: [{ type: "replied_to", id: "2" }] },
    { id: "5", text: "Other", conversation_id: "1", referenced_posts: [{ type: "replied_to", id: "9" }] },
  ] }]);
  const results = await f.search({ posts: ["https://x.com/user/status/2", "9"] });
  assert.deepEqual(results.matches.map((p) => p.id).sort(), ["2", "4", "5"]);
  assert.deepEqual(results.missingPostIds, ["9"]);
  assert.deepEqual(results.context.map((p) => p.id), ["1"]);
  await assert.rejects(f.search({ posts: ["https://example.org/user/status/2"] }), /post links/);
});

test("an expanded parent can be identified by an exact mention ID, never by position or unstructured text", async () => {
  const f = fixture();
  f.add([{
    data: [{
      id: "90", text: "@other @reader Good question!", author_id: "10",
      entities: { mentions: [{ username: "other", id: "13" }, { username: "reader", id: "12" }] },
      referenced_posts: [{ type: "replied_to", id: "80" }],
    }],
    includes: {
      users: [{ username: "builder", id: "10" }],
      posts: [question("80"), { id: "81", author_id: "76", text: "@reader Is it out?" }],
    },
  }]);
  const result = await f.search({ author: "builder", query: "formats" });
  assert.equal(result.matches[0].via, "replied_to");
  assert.equal(result.matches[0].authorSource, "profile");
  assert.equal(result.context[0].author, "reader");
  assert.equal(result.context[0].authorSource, "mention");
  assert.equal((await f.search({ posts: ["81"] })).matches[0].author, null);
  assert.equal((await f.search({ author: "reader" })).total, 1);
});

test("a large post has an exact end boundary that spans multiple library reads", async () => {
  const f = fixture();
  const originalPost = { id: "62", text: "Wrapper", article: { title: "Long text", plain_text: "🌱".repeat(55_000) } };
  const file = f.add([{ data: [originalPost] }]);
  const { read, endOffset } = (await f.search({ posts: ["62"] })).matches[0].original;
  assert.equal(read.limit, 100_000);
  assert.ok(endOffset! > read.offset! + read.limit!);
  assert.deepEqual(JSON.parse(f.originals.get(file)!.slice(read.offset, endOffset)), originalPost);
});

test("the question queue pages beyond eight, without keyword or engagement filters on the suggested reply lookup", async () => {
  const f = fixture();
  f.add([{ data: Array.from({ length: 11 }, (_, i) => question(String(1000 + i))) }]);
  const first = await f.search({ author: "@builder", query: "formats" });
  const second = await f.search({ author: "builder", query: "formats", offset: first.followUp?.nextOffset ?? 0 });
  assert.equal(first.followUp?.nextOffset, 8);
  assert.equal(second.followUp?.nextOffset, null);
  assert.equal(new Set([...first.followUp!.questionIds, ...second.followUp!.questionIds]).size, 11);
  assert.doesNotMatch(first.followUp!.query, /format|min_likes/);
});

test("observations with differing bodies stay inspectable and a full note survives a short wrapper", async () => {
  const f = fixture();
  f.add([{ data: [{ id: "33", text: "Short", note_post: { text: "Full body" } }] }]);
  f.add([{ data: [{ id: "33", text: "Another wrapper" }] }]);
  const results = await f.search({ posts: ["33"] });
  assert.equal(results.matches.length, 1);
  assert.equal(results.matches[0].differentObservations, true);
  assert.equal(results.matches[0].text, "Full body");
  const pinned = await f.search({ posts: ["33"], receipt: f.receipts[1].id });
  assert.equal(pinned.matches[0].text, "Another wrapper");
});

test("a completed lookup retires its suggestion without ruling out a future reply", async () => {
  const f = fixture();
  f.add([{ data: [question("73"), question("74")] }]);
  const before = await f.search({ author: "builder" });
  const query = before.followUp!.query;
  f.add([{ meta: { result_count: 0 } }], { status: "empty" });
  f.receipts[1] = { ...f.receipts[1], args: { query } };
  const checked = await f.search({ author: "builder" });
  assert.equal(checked.followUp, undefined);
  assert.deepEqual(checked.coverage.earlierReplyReceipts, [f.receipts[1].id]);
  assert.equal(checked.coverage.previouslyQueriedQuestions, 2);
  f.receipts[1] = { ...f.receipts[1], args: { query: query + " release" } };
  assert.equal((await f.search({ author: "builder" })).followUp?.total, 2);
});

test("private collections and generated commentary stay outside the public X lookup, and incomplete receipt coverage is visible", async () => {
  const f = fixture();
  for (const tool of ["x_bookmarks", "x_likes", "xsearch", "x_web_search"]) {
    f.add([{ data: [question("91")] }], { tool });
  }
  const invalid = f.add([{ data: [question("92")] }]);
  f.originals.set(invalid, "{");
  const missing = f.add([{ data: [question("93")] }]);
  f.originals.delete(missing);
  f.add([{ data: [question("94")] }]);
  f.receipts[f.receipts.length - 1] = { ...f.receipts.at(-1)!, rawFile: "project/sessions/other/raw/item-6.json" };
  f.add([{ data: [question("95")] }], { status: "partial" });
  const result = await f.search({});
  assert.equal(result.status, "partial");
  assert.equal(result.coverage.skippedCount, 3);
  assert.deepEqual(result.matches.map((item) => item.id), ["95"]);
  await assert.rejects(f.search({ receipt: f.receipts[0].id }), /no matching X API receipt/);
});

test("Just One replies match native parents and keep exact pointers into unmodified reply objects", async () => {
  const f = fixture();
  f.add([{ data: [question("101")], includes: { users: [{ id: "12", username: "asker" }] } }]);
  const raw = { tweet_id: "2131234567890123456", screen_name: "builder", user_info: { rest_id: "22", screen_name: "builder" },
    created_at: "Sat Dec 12 14:24:58 +0000 2026", text: "Yes.", in_reply_to_status_id_str: "101", conversation_id: "101" };
  const file = f.add([{ code: 0, data: { status: "ok", timeline: [raw,
    { ...raw, tweet_id: "579", in_reply_to_status_id_str: "103" }] } }], { tool: "x_reply_page" });
  f.originals.set(file, f.originals.get(file)!.replace('"public"', '"twitter/get-post-comments/v1"'));
  const result = await f.search({ author: "builder", query: "new formats" });
  assert.equal(result.status, "complete");
  assert.equal(result.total, 1);
  const hit = result.matches[0];
  assert.equal(hit.id, raw.tweet_id);
  assert.equal(hit.via, "replied_to");
  assert.equal(hit.authorId, "22");
  assert.equal(hit.original.provider, "justone");
  assert.equal(hit.original.pointer, "/responses/0/body/data/timeline/0");
  const read = hit.original.read;
  assert.deepEqual(JSON.parse(f.originals.get(file)!.slice(read.offset, hit.original.endOffset)), raw);
  assert.equal(result.context[0].id, "101");
  assert.equal(result.followUp, undefined);
  assert.equal((await f.search({ posts: ["101"] })).matches.length, 2);
});

test("unrecognized third-party response envelopes cannot masquerade as native X API posts", async () => {
  const f = fixture();
  f.add([{ data: [question("1")] }], { tool: "x_reply_page" });
  const result = await f.search({});
  assert.equal(result.total, 0);
  assert.equal(result.status, "partial");
  assert.equal(result.coverage.skippedCount, 1);
});
