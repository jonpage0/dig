import { Schema } from "effect";
import type { ReadFileResult, Receipt } from "../../core/library.ts";
import { collectionIssue } from "./observations.ts";
import { REPLIES_PATH, replyRow } from "./reply-page.ts";
import {
  articleLinks,
  HANDLE,
  excerpt,
  fullText,
  isPost,
  NUMERIC_ID,
  permalink,
  postId,
  rec,
  recs,
  references,
  str,
  textEntities,
  VIA_TIKHUB,
  type Json,
} from "./api-client.ts";

export const LibraryXPostsInput = Schema.Struct({
  dig: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(400)),
  query: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(300)).annotate({
    description: "All words, case-insensitive, in a post, Article, expanded link or directly referenced post. Plain text only.",
  })),
  author: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^@?[A-Za-z0-9_]{1,15}$/)).annotate({
    description: "Exact handle of the speaker. A reply can match via the question it answers.",
  })),
  posts: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isMaxLength(512))).check(
    Schema.isMinLength(1), Schema.isMaxLength(20),
  ).annotate({ description: "Post IDs or links. Includes direct replies, quotes and reposts that reference them." })),
  receipt: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(180)).annotate({
    description: "Restrict to one original by receipt ID, for example to inspect an earlier observation.",
  })),
  limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
  offset: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
});

type Request = typeof LibraryXPostsInput.Type;
type ReadOriginal = (file: string, limit: number) => Promise<ReadFileResult>;
const PUBLIC_READS = new Set(["x_search_posts", "x_post", "x_users", "x_reply_page"]);
const MAX_FILES = 128;
const MAX_CHARS = 48 * 1024 * 1024;

interface Observation {
  readonly id: string;
  readonly post: Json;
  /** A Just One record differs from the normalized X view. Point into the unmodified raw response. */
  readonly rawPost?: Json;
  readonly author: string | null;
  readonly authorSource?: "profile" | "mention";
  readonly text: string;
  readonly article: string;
  readonly title: string | null;
  readonly links: string[];
  readonly primary: boolean;
  readonly receipt: Receipt;
  readonly original: ReadFileResult;
  readonly pointer: string;
  readonly variants: boolean;
}

function linksOf(post: Json): string[] {
  const urls = recs(textEntities(post)?.urls).flatMap((link) => {
    const url = str(link.unwound_url) ?? str(link.expanded_url) ?? str(link.url);
    return url && /^https?:\/\//i.test(url) ? [url] : [];
  });
  return [...new Set([...urls, ...articleLinks(rec(post.article))])];
}

// Prefer full long-form text and attributed copies, then the latest observation.
// Never combine a post from one response with a profile from a different one.
function completeness(item: Observation) {
  const long = Boolean(item.article || rec(item.post.note_post)?.text || rec(item.post.note_tweet)?.text);
  const attribution = item.authorSource === "profile" ? 2 : item.authorSource === "mention" ? 1 : 0;
  return (long ? 3 : 0) + attribution;
}

function collect(posts: Map<string, Observation>, item: Observation) {
  const previous = posts.get(item.id);
  if (!previous) {
    posts.set(item.id, item);
    return;
  }
  const variants = previous.variants || previous.text !== item.text || previous.article !== item.article ||
    previous.title !== item.title || previous.post.author_id !== item.post.author_id;
  const chosen = completeness(previous) > completeness(item) ? previous : item;
  posts.set(item.id, { ...chosen, variants });
}

// X often omits the parent's profile. A structured mention with the same
// numeric author ID can still identify it. Never infer handles from prose.
function pageAuthors(body: Json) {
  const names = new Map<string, { handle: string; source: "profile" | "mention" } | null>();
  const add = (user: Json, source: "profile" | "mention") => {
    const id = str(user.id);
    const handle = str(user.username);
    if (!id || !NUMERIC_ID.test(id) || !handle || !HANDLE.test(handle)) return;
    const known = names.get(id);
    if (source === "mention" && known?.source === "profile") return;
    if (known === null || (known && known.handle.toLowerCase() !== handle.toLowerCase())) {
      names.set(id, null);
    } else {
      names.set(id, { handle, source });
    }
  };
  for (const user of recs(rec(body.includes)?.users)) add(user, "profile");
  for (const row of recs(body.data)) {
    if (str(row.username)) add(row, "profile");
    for (const mention of recs(textEntities(row)?.mentions)) add(mention, "mention");
  }
  return names;
}

function collectOriginal(posts: Map<string, Observation>, receipt: Receipt, original: ReadFileResult) {
  const raw = rec(JSON.parse(original.text));
  if (raw?.tool !== receipt.tool || raw.at !== receipt.at || !Array.isArray(raw.responses)) return false;
  let readable = false;
  let malformed = false;
  for (const [page, response] of raw.responses.entries()) {
    const body = rec(response?.body);
    if (!body || response.status !== 200 || String(response.label).includes(VIA_TIKHUB)) continue;
    if (receipt.tool === "x_reply_page") {
      const data = rec(body.data);
      if (response.label !== REPLIES_PATH.slice(5) || (body.code !== 0 && body.code !== "0") ||
        !Array.isArray(data?.timeline) || (data.status && data.status !== "ok")) continue;
      readable = true;
      for (const [index, value] of data.timeline.entries()) {
        const rawPost = rec(value);
        const parsed = rawPost && replyRow(rawPost);
        if (!rawPost || !parsed) { malformed = true; continue; }
        const { id, author, authorId, text, parent, publishedAt } = parsed;
        const post = { id, text, author_id: authorId, created_at: publishedAt, entities: rawPost.entities,
          referenced_posts: parent ? [{ type: "replied_to", id: parent }] : [] };
        collect(posts, { id, author, authorSource: author ? "profile" : undefined, text,
          original, receipt, rawPost, post, primary: true, variants: false,
          article: "", title: "", links: linksOf(post), pointer: `/responses/${page}/body/data/timeline/${index}` });
      }
      continue;
    }
    const includes = rec(body.includes);
    if (receipt.tool === "x_search_posts" && collectionIssue(body)) malformed = true;
    const names = pageAuthors(body);
    const groups = [
      ["data", body.data], ["includes/posts", includes?.posts], ["includes/tweets", includes?.tweets],
    ] as const;
    for (const [key, value] of groups) {
      if (!value) continue;
      const list = Array.isArray(value) ? value : [value];
      for (const [index, row] of list.entries()) {
        const post = rec(row);
        const id = str(post?.id);
        if (!post || !id || !NUMERIC_ID.test(id) || !isPost(post)) {
          if (key !== "data" || receipt.tool === "x_search_posts") malformed = true;
          continue;
        }
        const article = rec(post.article);
        const author = str(post.author_id);
        const profile = author ? names.get(author) : null;
        collect(posts, {
          id, post, receipt, original, primary: key === "data", variants: false,
          author: profile?.handle ?? null,
          authorSource: profile?.source,
          text: fullText(post),
          article: str(article?.plain_text) ?? "",
          title: str(article?.title) ?? str(post.article_title) ?? str(rec(post.article_title)?.title),
          links: linksOf(post),
          pointer: `/responses/${page}/body/${key}${Array.isArray(value) ? "/" + index : ""}`,
        });
        readable = true;
      }
    }
    if (Array.isArray(body.data) || rec(body.meta)?.result_count === 0) readable = true;
  }
  return readable && (malformed ? "partial" : "complete");
}

// If a post is repeated on several pages, replace just the chosen object with
// null in a temporary serialization. The first different character is its exact
// start. Never offer offsets if the original uses another serialization.
function repeatedObjectOffset(text: string, path: string[], fragment: string, spaces: number) {
  const document = JSON.parse(text);
  const selected = path.reduce((node, key) => node[key], document);
  const masked = JSON.stringify(document, (_key, value) => value === selected ? null : value, spaces);
  let at = 0;
  while (at < text.length && text[at] === masked[at]) at++;
  return masked.startsWith("null", at) && text.startsWith(fragment, at) &&
    masked.slice(at + 4) === text.slice(at + fragment.length) ? at : -1;
}

function readTarget(item: Observation) {
  const { file, text } = item.original;
  const path = item.pointer.split("/").slice(1);
  // Earlier archives used compact JSON.
  const spaces = text.startsWith("{\n") ? 2 : 0;
  const indent = " ".repeat(spaces * path.length);
  const raw = JSON.stringify(item.rawPost ?? item.post, null, spaces).replaceAll("\n", "\n" + indent);
  let offset = text.indexOf(raw);
  if (offset !== text.lastIndexOf(raw)) offset = repeatedObjectOffset(text, path, raw, spaces);
  if (offset < 0) return { read: { file } };
  return { read: { file, offset, limit: Math.min(raw.length, 100_000) }, endOffset: offset + raw.length };
}

function related(post: Json) {
  return references(post).flatMap((ref) => {
    const id = str(ref.id);
    const type = str(ref.type);
    return id && NUMERIC_ID.test(id) && type && ["replied_to", "quoted", "reposted", "retweeted"].includes(type)
      ? [{ id, type }] : [];
  });
}

function describe(item: Observation, words: string[]) {
  const body = [item.title, item.article || item.text].filter(Boolean).join("\n");
  const at = words.length ? body.toLowerCase().indexOf(words[0]) : -1;
  let start = Math.max(0, at - 100);
  if (start && /[\uDC00-\uDFFF]/.test(body[start])) start--;
  const part = body.slice(start);
  return {
    id: item.id,
    url: permalink(item.id, item.author),
    author: item.author,
    authorSource: item.authorSource,
    authorId: str(item.post.author_id),
    publishedAt: str(item.post.created_at),
    text: (start ? "…" : "") + excerpt(part, 560),
    ...(start || part.length > 560 ? { excerpted: true } : {}),
    ...(item.title ? { articleTitle: excerpt(item.title, 180) } : {}),
    ...(item.links.length ? { links: item.links.slice(0, 5).map((url) => excerpt(url, 320)) } : {}),
    ...(item.variants ? { differentObservations: true } : {}),
    references: related(item.post),
    original: {
      ...(item.rawPost ? { provider: "justone" } : {}),
      receipt: item.receipt.id,
      observedAt: item.receipt.at,
      location: item.primary ? "result" : "expansion",
      pointer: item.pointer,
      ...readTarget(item),
    },
  };
}

function byNewest(a: Observation, b: Observation) {
  const posted = (item: Observation) => Date.parse(String(item.post.created_at)) || 0;
  return posted(b) - posted(a) || b.id.localeCompare(a.id);
}

function followUp(questions: Observation[], author: string, offset: number) {
  // Eight clauses fit the recent-search query length even with full-length IDs.
  const ids = questions.slice(offset, offset + 8).map((post) => post.id);
  if (!ids.length) return null;
  return {
    questionIds: ids,
    total: questions.length,
    nextOffset: offset + ids.length < questions.length ? offset + ids.length : null,
    query: `from:${author} (${ids.map((id) => "in_reply_to_tweet_id:" + id).join(" OR ")})`,
    note: "These questions mention the author and have no matching direct reply here. Optional paid x_search_posts query. Set your time window, using archive for older posts.",
  };
}

// Recognize only the exact suggested lookup form. A broad search or a keyword
// filter might miss an answer. Previous checks describe attempts, never absence.
function previouslyQueried(sources: readonly Receipt[], author: string) {
  const checks = new Map<string, string>();
  for (const call of sources) {
    if (call.tool !== "x_search_posts" || !["empty", "success"].includes(call.status)) continue;
    const query = str(call.args?.query);
    const batch = query?.match(/^from:(\w+) \((in_reply_to_tweet_id:\d+(?: OR in_reply_to_tweet_id:\d+)*)\)$/i);
    if (batch?.[1].toLowerCase() !== author) continue;
    for (const id of batch[2].match(/\d+/g) ?? []) checks.set(id, call.id);
  }
  return checks;
}

/** Local, per-dig retrieval. Never calls X, writes a receipt, or follows a link. */
export async function retainedXPosts(
  args: Request,
  calls: readonly Receipt[],
  read: ReadOriginal,
  signal?: AbortSignal,
  session?: string | null,
) {
  const ids = new Set((args.posts ?? []).map((value) => {
    const id = postId(value);
    if (!id) throw new Error("posts must contain numeric X IDs or X post links.");
    return id;
  }));
  const words = args.query?.toLowerCase().trim().split(/\s+/) ?? [];
  if (args.query !== undefined && !words[0]) throw new Error("Use a nonblank query.");
  const author = args.author?.replace(/^@/, "").toLowerCase();
  const sources = calls.filter((call) => call.source === "x" && PUBLIC_READS.has(call.tool) &&
    (args.receipt === undefined || args.receipt === call.id));
  if (args.receipt && !sources.length) throw new Error("This dig has no matching X API receipt.");

  const posts = new Map<string, Observation>();
  const skipped: string[] = [];
  const incomplete: string[] = [];
  let readCount = 0;
  let remaining = MAX_CHARS;
  const [folder, digId] = args.dig.split("/");
  for (const call of sources) {
    if (signal?.aborted) throw new Error("Local X search cancelled.");
    const file = call.rawFile;
    if (file !== `${folder}/sessions/${session || digId}/raw/${call.id}.json` ||
        readCount >= MAX_FILES || remaining <= 0) {
      skipped.push(call.id);
      continue;
    }
    try {
      const original = await read(file, remaining);
      remaining -= original.text.length;
      const status = original.file === file && original.nextOffset === null && collectOriginal(posts, call, original);
      if (!status) {
        skipped.push(call.id);
        continue;
      }
      if (status === "partial" || !["success", "empty"].includes(call.status)) incomplete.push(call.id);
      readCount++;
    } catch {
      skipped.push(call.id);
    }
  }

  // Match terms on one post at a time. The author filter always applies to
  // the speaker. An explicit parent ID can connect a keyword-free reply.
  const anchors = new Set<string>();
  for (const post of posts.values()) {
    if (ids.size && !ids.has(post.id)) continue;
    const text = [post.text, post.title, post.article, ...post.links].join("\n").toLowerCase();
    if (words.every((word) => text.includes(word))) anchors.add(post.id);
  }
  if (!words.length) for (const id of ids) anchors.add(id);

  const direct = new Set<string>();
  const found: { item: Observation; via: string }[] = [];
  for (const item of posts.values()) {
    if (author && item.author?.toLowerCase() !== author) continue;
    const refs = related(item.post);
    for (const ref of refs) if (ref.type === "replied_to") direct.add(ref.id);
    const link = refs.find((ref) => anchors.has(ref.id));
    if (anchors.has(item.id)) found.push({ item, via: "post" });
    else if (link) found.push({ item, via: link.type });
  }
  found.sort((a, b) => Number(ids.has(b.item.id)) - Number(ids.has(a.item.id)) || byNewest(a.item, b.item));

  const offset = args.offset ?? 0;
  const limit = args.limit ?? 8;
  const page = found.slice(offset, offset + limit);
  const selected = new Set(page.map(({ item }) => item.id));
  const context = new Set<string>();
  for (const { item } of page) {
    for (const ref of related(item.post)) if (posts.has(ref.id) && !selected.has(ref.id)) context.add(ref.id);
  }
  const questions = author ? [...posts.values()].filter((post) =>
    anchors.has(post.id) && !direct.has(post.id) && /[?？]/.test(post.text.replace(/https?:\/\/\S+/gi, "")) &&
    post.author?.toLowerCase() !== author &&
    recs(textEntities(post.post)?.mentions).some((mention) => str(mention.username)?.toLowerCase() === author)
  ).sort(byNewest) : [];
  const checked = author ? previouslyQueried(sources, author) : new Map<string, string>();
  const pending = questions.filter((post) => !checked.has(post.id));
  const priorChecks = new Set(questions.flatMap((post) => checked.get(post.id) ?? []));
  const next = author ? followUp(pending, author, offset) : null;
  for (const id of next?.questionIds ?? []) if (!selected.has(id)) context.add(id);
  const partial = readCount === 0 || skipped.length > 0 || incomplete.length > 0;
  return {
    dig: args.dig,
    status: partial ? "partial" : "complete",
    coverage: {
      receipts: sources.length, read: readCount, postIds: posts.size,
      ...(priorChecks.size ? {
        previouslyQueriedQuestions: questions.length - pending.length,
        earlierReplyReceipts: [...priorChecks],
      } : {}),
      ...(incomplete.length ? { partialReceipts: incomplete.slice(0, 12), partialCount: incomplete.length } : {}),
      skipped: skipped.slice(0, 12), skippedCount: skipped.length,
      ...(remaining <= 0 || sources.length > MAX_FILES ? { hint: "Narrow to one receipt for omitted evidence." } : {}),
    },
    missingPostIds: [...ids].filter((id) => !posts.has(id)),
    matches: page.map(({ item, via }) => ({ ...describe(item, words), via })),
    context: [...context].map((id) => describe(posts.get(id)!, words)),
    ...(next ? { followUp: next } : {}),
    total: found.length,
    nextOffset: offset + limit < found.length ? offset + limit : null,
  };
}
