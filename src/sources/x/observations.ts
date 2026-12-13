/** Browser-safe X response interpretation shared by live calls and retained evidence. */
type Json = Record<string, unknown>;

export const rec = (value: unknown): Json | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;

export const num = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
};

/** Empty collections need an explicit empty list or an explicit zero. */
export function collectionIssue(body: Json): string | null {
  const reported = rec(body.meta)?.result_count;
  if (body.data === undefined && num(reported) === 0) return null;
  if (!Array.isArray(body.data) || body.data.some((item) => !rec(item))) return "X returned malformed result data.";
  if (reported !== undefined && num(reported) !== body.data.length) return "X returned a different number of rows than reported.";
  return null;
}

export const BUCKET_MS = { minute: 60_000, hour: 3_600_000, day: 86_400_000 } as const;
export type CountBucket = { start: number; end: number; count: number };

export function parseXTime(value: unknown): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i.test(value)) {
    return NaN;
  }
  const ms = Date.parse(value);
  // Date.parse normalizes February 30, for example, into March.
  const day = value.slice(0, 10);
  return Number.isFinite(ms) && new Date(day).toISOString().startsWith(day) ? ms : NaN;
}

function addCountPage(
  body: Record<string, unknown>,
  duration: number,
  buckets: CountBucket[],
  issues: Set<string>,
): void {
  const meta = rec(body.meta);
  const reported = meta?.total_post_count ?? meta?.total_tweet_count;
  if (!Array.isArray(body.data) && body.data != null) {
    issues.add("X returned malformed count data.");
    return;
  }
  if (!body.data?.length) {
    if (num(reported) !== 0) issues.add("X returned neither count buckets nor a confirmed zero.");
    return;
  }
  let subtotal = 0;
  for (const item of body.data) {
    const row = rec(item);
    const start = parseXTime(row?.start);
    const end = parseXTime(row?.end);
    const value = num(row?.post_count ?? row?.tweet_count);
    if (!(start < end) || end - start > duration || value === null || !Number.isSafeInteger(value) || value < 0) {
      issues.add("Skipped invalid count buckets.");
      continue;
    }
    buckets.push({ start, end, count: value });
    subtotal += value;
  }
  if (reported !== undefined && num(reported) !== subtotal) {
    issues.add("A page total disagrees with its valid buckets.");
  }
}

// X pages backward in time, with buckets ordered oldest to newest inside each page.
function orderedBuckets(rows: CountBucket[], from: number, to: number, issues: Set<string>): CountBucket[] {
  const accepted: CountBucket[] = [];
  for (const bucket of rows.sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (bucket.start < from || bucket.end > to) {
      issues.add("Skipped buckets outside the requested window.");
      continue;
    }
    const prior = accepted.at(-1);
    if (prior && bucket.start < prior.end) {
      issues.add("Skipped duplicate or overlapping buckets after the first.");
      continue;
    }
    if (prior && bucket.start > prior.end) issues.add("There are gaps between returned buckets.");
    accepted.push(bucket);
  }
  const first = accepted[0];
  const last = accepted.at(-1);
  if ((first && Number.isFinite(from) && first.start > from) || (last && Number.isFinite(to) && last.end < to)) {
    issues.add("X did not cover the full requested window.");
  }
  return accepted;
}

export function countSeries(bodies: readonly unknown[], duration: number, from: number, to: number) {
  const issues = new Set<string>();
  const rows: CountBucket[] = [];
  for (const body of bodies) addCountPage(rec(body) ?? {}, duration, rows, issues);
  const buckets = orderedBuckets(rows, from, to, issues);
  const total = buckets.reduce((sum, b) => sum + b.count, 0);
  const partialIntervals = buckets.filter((b) => b.end - b.start < duration).length;
  return { buckets, total, partialIntervals, issues };
}

export function intervalLabel(bucket: CountBucket, duration: number): string {
  const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
  const edge = bucket.end - bucket.start < duration ? " (partial interval)" : "";
  return `[${iso(bucket.start)}, ${iso(bucket.end)}): ${bucket.count.toLocaleString("en-US")}${edge}`;
}
