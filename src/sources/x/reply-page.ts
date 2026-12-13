import { Effect, Schema } from "effect";
import { defineAction, failed, outcome } from "../../core/plugin.ts";
import { justOneGet } from "../shared/justone.ts";
import { HANDLE, NUMERIC_ID, excerpt, num, permalink, postId, rec, str, type Json } from "./api-client.ts";

export const REPLIES_PATH = "/api/twitter/get-post-comments/v1";
const numericId = (x: unknown) => {
  const v = str(x);
  return v && NUMERIC_ID.test(v) && v !== "0" ? v : null;
};

// Membership in a conversation alone does not identify the post someone answered.
export function replyRow(post: Json) {
  const id = numericId(post.tweet_id);
  const text = str(post.text);
  if (!id || !text) return;
  const user = rec(post.user_info);
  const name = str(user?.screen_name) ?? str(post.screen_name);
  const parent = numericId(post.in_reply_to_status_id_str);
  const timestamp = Date.parse(str(post.created_at) ?? "");
  const publishedAt = Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
  return {
    id, text, parent, publishedAt, conversation: numericId(post.conversation_id),
    author: name && HANDLE.test(name) ? name : null,
    authorId: numericId(user?.rest_id),
    likes: num(post.favorites), replies: num(post.replies),
  };
}

export const xReplyPageAction = defineAction({
  name: "x_reply_page",
  description: "Read one cursor page of public X replies via Just One, separating direct parent matches from nested or unlinked posts. Explicit paid alternative to the X API.",
  schema: Schema.Struct({
    post: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
    cursor: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4096))),
  }),
  execute: (a, ctx) => Effect.gen(function* () {
    const tweetId = postId(a.post);
    if (!tweetId || tweetId === "0") return failed("Supply one numeric X post ID or status URL.");
    if (a.cursor && /\s/.test(a.cursor)) return failed("Use the exact next cursor from the prior reply page.");
    const r = yield* justOneGet(REPLIES_PATH, { tweetId, cursor: a.cursor }, ctx);
    if (!r.ok) return r.cancelled ? outcome("cancelled", "Research call cancelled") : failed(r.error);
    const data = rec(r.payload.data);
    if (!data || !Array.isArray(data.timeline) || (data.status && data.status !== "ok")) {
      return failed("Just One did not return a usable reply page. No inference about discussion size.");
    }
    const seen = new Set<string>();
    const items = [];
    let skipped = 0;
    for (const entry of data.timeline) {
      const p = replyRow(rec(entry) ?? {});
      if (!p) { skipped++; continue; }
      if (seen.has(p.id) || p.id === tweetId) continue;
      seen.add(p.id);
      const link = p.parent === tweetId ? "direct" : p.parent ? "other-parent" : "unlinked";
      items.push({ ...p, text: excerpt(p.text, 400), url: permalink(p.id, p.author), link });
    }
    const direct = items.filter(p => p.link === "direct").length;
    const cursor = str(data.next_cursor);
    const next = cursor && cursor !== "0" && cursor !== a.cursor ? cursor : null;
    const incomplete = skipped || cursor && cursor === a.cursor;
    return outcome(incomplete ? "partial" : items.length ? "success" : "empty",
      `Just One · public X reply sample for ${tweetId}\n${direct} direct of ${items.length} unique posts. ${skipped} unusable rows. ` +
      (next ? "Another page is available." : "No advancing cursor returned.") +
      " This is a sample. Verify parent IDs and retain the distinction from X API observations.",
      { provider: "justone", post: tweetId, direct, skipped, nextCursor: next, items });
  }),
});
