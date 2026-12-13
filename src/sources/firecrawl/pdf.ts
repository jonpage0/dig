/** Normalize Firecrawl's physical pages for the agent and the retained evidence viewer. */
type Json = Record<string, unknown>;
const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Json : null;
const positiveInt = (value: unknown) =>
  typeof value === "number" && value > 0 && Number.isSafeInteger(value) ? value : null;

interface Page {
  readonly number: number;
  readonly markdown: string;
  readonly layout: string[];
}

function boundingBox(value: unknown) {
  if (!Array.isArray(value) || value.length !== 4 ||
      value.some((n) => !Number.isFinite(n) || n < 0 || n > 1)) return null;
  const [x0, y0, x1, y1] = value;
  return x0 <= x1 && y0 <= y1 ? value.join(", ") : null;
}

export function pdfPages(data: Json, options: { maxPages: number; blocks?: boolean }) {
  const metadata = record(data.metadata);
  const parsed = positiveInt(metadata?.numPages);
  const total = positiveInt(metadata?.totalPages);
  const issues = new Set<string>();
  const byPage = new Map<number, Page>();
  for (const value of Array.isArray(data.pages) ? data.pages : []) {
    const page = record(value);
    const number = positiveInt(page?.pageNumber);
    if (!number || typeof page?.markdown !== "string" || byPage.has(number) ||
        number > options.maxPages || (total !== null && number > total)) {
      issues.add("Some page numbers were duplicated, out of range or missing text.");
      continue;
    }
    byPage.set(number, { number, markdown: page.markdown, layout: [] });
  }
  const pages = [...byPage.values()].sort((a, b) => a.number - b.number);
  if (!pages.length) issues.add("No physical page text returned. Document text cannot establish page numbers.");
  if (pages.some((p, i) => p.number !== i + 1) || (parsed && pages.length && parsed !== pages.length)) {
    issues.add("Returned pages have gaps or disagree with the reported page count.");
  }
  const reported = parsed ?? pages.length;
  if (total && reported < total) issues.add(`Only ${reported} of ${total} physical pages were parsed.`);
  if (!total && reported >= options.maxPages) issues.add("Page limit reached. The full document length is unknown.");
  if (reported > options.maxPages || (total && reported > total)) issues.add("The reported page count exceeds the expected range.");

  if (options.blocks) {
    const seen = new Set<number>();
    for (const value of Array.isArray(data.blocks) ? data.blocks : []) {
      const row = record(value);
      const page = byPage.get(positiveInt(row?.pageNumber) ?? 0);
      if (!page || seen.has(page.number) || !Array.isArray(row?.items) || (row.status && row.status !== "ok")) {
        issues.add("Some layout pages were unavailable or inconsistent.");
        continue;
      }
      seen.add(page.number);
      for (const element of row.items) {
        const block = record(element);
        if (typeof block?.id !== "string" || typeof block.type !== "string") {
          issues.add("Skipped an invalid layout block.");
          continue;
        }
        const box = boundingBox(block.bbox);
        if (!box) issues.add("Some blocks have no usable coordinates.");
        const label = typeof block.content === "string" ? block.content.replace(/\s+/g, " ").trim() : "";
        const preview = label.length > 120 ? label.slice(0, 119).replace(/[\uD800-\uDBFF]$/, "") + "…" : label;
        page.layout.push(`${block.id} · ${block.type} · ${box ? "[" + box + "]" : "box unavailable"} ${preview}`.trim());
      }
    }
    if (pages.some((page) => !seen.has(page.number) || (page.markdown.trim() && !page.layout.length))) {
      issues.add("Requested layout missing for one or more pages.");
    }
  }

  return { pages, parsed, total, warnings: [...issues] };
}
