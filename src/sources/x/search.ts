/**
 * `x_search_posts` and `x_count_posts`: recent and full-archive X API search and volume counts.
 */
import { Effect, Schema } from "effect";
import {
  defineAction,
  failed,
  outcome,
  type OutcomeStatus,
} from "../../core/plugin.ts";
import {
  bearerToken,
  bounded,
  count,
  formatSearchMatches,
  OUTPUT_LIMIT,
  references,
  REPOST_TYPES,
  type Json,
  MAX_COUNT_PAGES,
  MAX_SEARCH_PAGES,
  missingKey,
  newIncludes,
  nextToken,
  READS_NOTE,
  RECENT_WINDOW_MS,
  SEARCH_LIMIT,
  SEARCH_LIMIT_MAX,
  searchPages,
  searchQueryError,
  startTime,
  str,
  timeWindow,
  X_API_DOCS_URL,
  X_READS_BILLING,
  xRead,
  ZERO_NOTE,
} from "./api-client.ts";
import { BUCKET_MS, countSeries, intervalLabel, parseXTime, type CountBucket } from "./observations.ts";

const SORT_VALUES = ["recency", "relevancy"] as const;
const GRANULARITIES = ["minute", "hour", "day"] as const;
type Granularity = (typeof GRANULARITIES)[number];

function recentStartTimeError(
  start: string | null,
  archive: boolean,
  noun: "search" | "count",
): string | null {
  if (archive || !start) return null;
  const ms = Date.parse(start);
  if (!Number.isFinite(ms) || ms >= Date.now() - RECENT_WINDOW_MS) return null;
  const hint =
    noun === "search"
      ? "Pass archive: true to search the full archive (at 1 request/sec), or use a start_time within the last 7 days; no request was sent."
      : "Pass archive: true to count across the full archive, or use a start_time within the last 7 days; no request was sent.";
  return `start_time (${start}) is more than 7 days old; X's recent ${noun} only covers the last 7 days. ${hint}`;
}

function searchWindow(
  args: { start_time?: string; end_time?: string; archive?: boolean },
  noun: "search" | "count",
) {
  const archive = args.archive === true;
  const from = args.start_time === undefined ? -Infinity : parseXTime(args.start_time);
  const to = args.end_time === undefined ? Infinity : parseXTime(args.end_time);
  if (Number.isNaN(from) || Number.isNaN(to)) {
    return { error: "Use ISO timestamps with time zones for start_time and end_time. No request was sent." };
  }
  if (from >= to) return { error: "end_time must be after start_time. No request was sent." };
  if (from > Date.now() || (Number.isFinite(to) && to > Date.now())) {
    return { error: `A ${noun} cannot include future times. Omit end_time for the latest posts. No request was sent.` };
  }
  const old = recentStartTimeError(args.start_time ?? null, archive, noun);
  if (old) return { error: old };
  if (!archive && to <= Date.now() - RECENT_WINDOW_MS) {
    return { error: `The recent ${noun} covers 7 days. Use archive: true with start_time for older posts. No request was sent.` };
  }
  return { from, to };
}

function sampleOf(posts: readonly Json[]) {
  const authors = new Set<string>();
  const conversations = new Set<string>();
  let replies = 0, quotes = 0, reposts = 0;
  const times: number[] = [];
  for (const post of posts) {
    const author = str(post.author_id);
    const conversation = str(post.conversation_id);
    if (author) authors.add(author);
    if (conversation) conversations.add(conversation);
    const time = Date.parse(String(post.created_at ?? ""));
    if (Number.isFinite(time)) times.push(time);
    const refs = references(post);
    if (refs.some((ref) => ref.type === "replied_to")) replies++;
    if (refs.some((ref) => ref.type === "quoted")) quotes++;
    if (refs.some((ref) => REPOST_TYPES.has(String(ref.type)))) reposts++;
  }
  return {
    authorIds: authors.size, conversationIds: conversations.size, replies, quotes, reposts,
    oldest: times.length ? new Date(Math.min(...times)).toISOString() : null,
    newest: times.length ? new Date(Math.max(...times)).toISOString() : null,
  };
}

export const XSearchPostsSchema = Schema.Struct({
  query: Schema.String.check(Schema.isMinLength(1)).annotate({
    description:
      "X API query. Group OR alternatives in parentheses. Use start_time and end_time for dates.",
  }),
  archive: Schema.optionalKey(Schema.Boolean).annotate({
    description:
      "false (default): the last 7 days. true: the full archive, at one request per second.",
  }),
  start_time: Schema.optionalKey(Schema.String).annotate({
    description:
      "Earliest post time, ISO 8601 (e.g. 2026-10-01T00:00:00Z); within the last 7 days unless archive is true.",
  }),
  end_time: Schema.optionalKey(Schema.String).annotate({
    description: "Latest post time, ISO 8601.",
  }),
  sort: Schema.optionalKey(Schema.Literals(SORT_VALUES)).annotate({
    description: "Order of results (default recency).",
  }),
  limit: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: SEARCH_LIMIT_MAX })),
  ).annotate({
    description: "Posts to return, paged internally (default 25, max 500).",
  }),
});

export const xSearchPostsAction = defineAction({
  name: "x_search_posts",
  description:
    "Search X by recency or relevancy (group OR alternatives in parentheses, minimum request of 10 posts per page plus possible expansions). " +
    "Search the last 7 days by default, or use archive true for the full archive from 2006-03-21 unless start_time says otherwise, at one request per second. " +
    `Pages internally up to limit (default 25, max 500; at most 50 pages). Shows sample composition, post links, long-form text and article excerpts. Each page is retained when enabled. Requires X_BEARER_TOKEN. ${READS_NOTE}.`,
  schema: XSearchPostsSchema,
  billing: X_READS_BILLING,
  execute: (args, ctx) =>
    Effect.gen(function* () {
      const token = bearerToken();
      if (!token) return failed(missingKey());
      const query = String(args.query ?? "").trim();
      if (!query) return failed("query is required: X search syntax, as on x.com search.");
      const queryError = searchQueryError(args.query);
      if (queryError) return failed(queryError);
      const archive = args.archive === true;
      const limit = Number(args.limit ?? SEARCH_LIMIT);
      const sort = args.sort === "relevancy" ? "relevancy" : "recency";
      const inc = newIncludes();
      const start = startTime(args, archive);
      const window = searchWindow(args, "search");
      if (window.error) return failed(window.error);
      const result = yield* searchPages(
        archive ? "all" : "recent",
        {
          query,
          sort_order: sort,
          start_time: start ?? undefined,
          end_time: str(args.end_time) ?? undefined,
        },
        limit,
        archive ? "full-archive search" : "recent search",
        inc,
        ctx,
        token,
      );
      if (result.cancelled) return outcome("cancelled", "Research call cancelled");
      const scope = [
        archive ? "full archive" : "last 7 days",
        timeWindow(start, str(args.end_time)),
        sort === "relevancy" ? "most relevant first" : "newest first",
      ]
        .filter(Boolean)
        .join(", ");
      const reachedLimit = result.more && !result.error && !result.capped;
      const head = `X search for "${query}" (${scope}): ${count(result.posts.length, "post", "posts")} over ${count(result.pages, "page", "pages")}${reachedLimit ? `; X has more beyond limit ${limit}` : ""}.`;
      const sample = sampleOf(result.posts);
      const details = {
        endpoint: archive ? "/2/tweets/search/all" : "/2/tweets/search/recent",
        pages: result.pages,
        returned: result.posts.length,
        sample,
        reads: result.reads,
        more: result.more,
        capped: result.capped,
      };
      if (result.error && !result.posts.length) {
        return outcome("failed", `ERROR: ${result.error}\n${head}`, details);
      }
      const lines = [
        head,
        ...(result.posts.length ? [
          `Sample: ${sample.authorIds} distinct author IDs, ${sample.conversationIds} conversation IDs, ${sample.replies} replies, ${sample.quotes} quotes, ${sample.reposts} reposts. Categories can overlap.`,
          ...(sample.oldest ? [`Observed post times: ${sample.oldest} to ${sample.newest}.`] : []),
        ] : []),
        ...(result.reads ? [`Fetched ${result.reads.primary} primary rows and ${result.reads.expanded} expanded references before deduplication and display limits.`] : []),
        ...(result.error
          ? [`Page ${result.pages} failed or reported a problem, so later matches may be missing: ${result.error}`]
          : []),
        ...(result.capped
          ? [
              `Stopped at the ${MAX_SEARCH_PAGES}-page safety limit with ${result.posts.length} of the ${limit} posts asked for; X has more. Narrow the window with start_time and end_time to read further.`,
            ]
          : []),
      ];
      if (result.posts.length) {
        lines.push("", ZERO_NOTE);
        const available = OUTPUT_LIMIT - lines.join("\n").length;
        lines.push(...formatSearchMatches(result.posts, inc, available));
      } else if (!result.error) {
        lines.push("", "X found no posts matching this query.");
      }
      const status: OutcomeStatus =
        result.error || result.capped ? "partial" : result.posts.length ? "success" : "empty";
      return outcome(status, bounded(lines.join("\n")), details);
    }),
});

export const XCountPostsSchema = Schema.Struct({
  query: Schema.String.check(Schema.isMinLength(1)).annotate({
    description: "X search query whose matching posts to count.",
  }),
  archive: Schema.optionalKey(Schema.Boolean).annotate({
    description:
      "false (default): the last 7 days. true: the full archive, which needs start_time.",
  }),
  start_time: Schema.optionalKey(Schema.String).annotate({
    description: "Start of the counted window, ISO 8601. Required with archive true.",
  }),
  end_time: Schema.optionalKey(Schema.String).annotate({
    description: "End of the counted window, ISO 8601.",
  }),
  granularity: Schema.optionalKey(Schema.Literals(GRANULARITIES)).annotate({
    description: "Bucket size (default day).",
  }),
});

const COUNT_EDGE_LIMIT = 400;

function countLines(buckets: CountBucket[], duration: number): string[] {
  const line = (bucket: CountBucket) => intervalLabel(bucket, duration);
  // Show both ends of long minute series within the X output budget.
  if (buckets.length <= COUNT_EDGE_LIMIT * 2) return buckets.map(line);
  return [
    ...buckets.slice(0, COUNT_EDGE_LIMIT).map(line),
    `… ${buckets.length - COUNT_EDGE_LIMIT * 2} intermediate buckets omitted from this view. Read the original if retained, or narrow the window.`,
    ...buckets.slice(-COUNT_EDGE_LIMIT).map(line),
  ];
}

export const xCountPostsAction = defineAction({
  name: "x_count_posts",
  description:
    "Count X posts by minute, hour or day (default day) for trend comparisons using equal complete intervals. " +
    `Full-archive counts need archive true and start_time. Returns chronological UTC intervals and a total with coverage warnings. Follows at most ${MAX_COUNT_PAGES} pages, showing the first and last ${COUNT_EDGE_LIMIT} buckets for long series. Requires X_BEARER_TOKEN. Cost is unknown (see ${X_API_DOCS_URL}).`,
  schema: XCountPostsSchema,
  // Billing omitted: X count requests report no per-call charge and return no posts/accounts.
  execute: (args, ctx) =>
    Effect.gen(function* () {
      const token = bearerToken();
      if (!token) return failed(missingKey());
      const query = String(args.query ?? "").trim();
      if (!query) return failed("query is required: X search syntax, as on x.com search.");
      const queryError = searchQueryError(args.query);
      if (queryError) return failed(queryError);
      const archive = args.archive === true;
      if (archive && !str(args.start_time)) {
        return failed(
          `A full-archive count needs start_time (and may take end_time): a count from X's archive start in 2006 can run past the ${MAX_COUNT_PAGES} pages of X's buckets Dig follows and stop with an incomplete total. Pass the window to count; no request was sent.`,
        );
      }
      const granularity: Granularity =
        args.granularity && (GRANULARITIES as readonly string[]).includes(args.granularity)
          ? args.granularity
          : "day";
      const endpoint = archive ? "/2/tweets/counts/all" : "/2/tweets/counts/recent";
      const start = startTime(args, archive);
      const window = searchWindow(args, "count");
      if (window.error !== undefined) return failed(window.error);
      const { from, to } = window;
      const duration = BUCKET_MS[granularity];
      const bodies: Json[] = [];
      const cursors = new Set<string>();
      let pageToken: string | null = null;
      let pages = 0;
      let error: string | null = null;

      do {
        if (ctx.signal.aborted) return outcome("cancelled", "Research call cancelled");
        pages += 1;
        const answer = yield* xRead(
          endpoint,
          {
            query,
            granularity,
            start_time: start ?? undefined,
            end_time: str(args.end_time) ?? undefined,
            next_token: pageToken ?? undefined,
          },
          pages === 1 ? "post counts" : `post counts, page ${pages}`,
          ctx,
          token,
        );
        if (!answer.ok) {
          if (answer.cancelled) return outcome("cancelled", "Research call cancelled");
          error = answer.message;
          break;
        }
        bodies.push(answer.body);
        pageToken = nextToken(answer.body);
        if (answer.problem) {
          error = answer.problem;
          break;
        }
        if (pageToken && cursors.has(pageToken)) {
          error = "X repeated a pagination token. Stopped before requesting the same page again.";
          break;
        }
        if (pageToken) cursors.add(pageToken);
      } while (pageToken && pages < MAX_COUNT_PAGES);

      const { buckets, issues, total, partialIntervals } = countSeries(bodies, duration, from, to);
      if (error) issues.add(`Page ${pages} failed or reported a problem. ${error}`);
      else if (pageToken) issues.add(`Stopped after ${pages} pages with more buckets available. Narrow the window.`);

      const none = issues.size > 0 && !buckets.length;
      const details = {
        endpoint,
        granularity,
        pages,
        buckets: buckets.length,
        partialIntervals,
        ...(none ? {} : { total }),
        more: Boolean(pageToken),
      };
      const scope = [
        archive ? "full archive" : "last 7 days",
        timeWindow(start, str(args.end_time)),
        `per ${granularity}`,
      ]
        .filter(Boolean)
        .join(", ");
      const title = `X post counts for "${query}" (${scope})`;
      if (none) return outcome("failed", `ERROR: ${[...issues].join(" ")}\n${title}`, details);
      const lines = [
        `${title}: ${issues.size ? "partial subtotal of " : ""}${count(total, "post", "posts")} in ${count(buckets.length, "bucket", "buckets")}.`,
        ...issues,
        "UTC intervals include the start and exclude the end. Compare complete intervals of equal length.",
        ...countLines(buckets, duration),
      ];
      const status: OutcomeStatus = issues.size ? "partial" : total > 0 ? "success" : "empty";
      return outcome(status, bounded(lines.join("\n")), details);
    }),
});
