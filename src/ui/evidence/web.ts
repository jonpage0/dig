import { pdfPages } from "../../sources/firecrawl/pdf.ts";
import { hostname, plural, shortDate } from "../format.ts";
import {
  failedCall,
  excerpt,
  noItems,
  nonEmpty,
  obj,
  objs,
  query,
  scope,
  str,
  strs,
  type ActionPart,
  type EvidenceCall,
  type EvidenceItem,
  type EvidenceResult,
} from "./read.ts";

function asked(call: EvidenceCall): string | undefined {
  const a = call.args;
  const q = str(a.query) ?? (strs(a.query).join(" | ") || undefined);
  if (q) return q;
  return (
    str(objs(a.messages).filter((m) => m.role === "user").at(-1)?.content) ??
    str(a.instructions)
  );
}

function action(call: EvidenceCall): ActionPart[] {
  const a = call.args;
  const q = asked(call);
  const urls = strs(a.urls);
  switch (call.tool) {
    case "exa_search":
      return [
        "searched the web with Exa for",
        ...query(q),
        ...scope([str(a.type) && str(a.type) !== "auto" ? str(a.type) : undefined, str(a.category)]),
      ];
    case "exa_contents":
      return [`fetched ${urls.length ? plural(urls.length, "page") : "pages"} with Exa`];
    case "exa_images":
      return ["looked at pictures from", plural(strs(a.links).length, "link")];
    case "exa_similar":
      return ["asked Exa for pages like", str(a.url) ?? "a page"];
    case "exa_research":
      return ["ran Exa research on", ...query(q)];
    case "firecrawl_scrape":
      return ["scraped", str(a.url) ?? "a page", "with Firecrawl"];
    case "firecrawl_map":
      return ["mapped URLs on", str(a.url) ?? "a site", "with Firecrawl"];
    default:
      return [`called ${call.tool} with`, ...query(q)];
  }
}

function addPage(pages: Map<string, EvidenceItem>, p: Record<string, unknown>): void {
  const url = str(p.url);
  if (!url || pages.has(url)) return;
  const date = str(p.publishedDate) ?? str(p.date) ?? str(p.last_updated);
  pages.set(url, {
    kind: "page",
    key: url,
    title: str(p.title) ?? url.replace(/^https?:\/\//, ""),
    url,
    meta: nonEmpty([
      hostname(url),
      str(p.author),
      date && !Number.isNaN(Date.parse(date)) ? shortDate(date) : date,
    ]),
  });
}

function readPictures(call: EvidenceCall, responseBodies: readonly unknown[]): EvidenceResult {
  const seen = responseBodies
    .flatMap((body) => objs(obj(body)?.results))
    .filter((p) => str(p.url) && p.result !== "not opened");
  return {
    action: action(call),
    result: failedCall(call)
      ? undefined
      : seen.length
        ? `${plural(seen.filter((p) => p.result === "shown").length, "picture")} shown; pictures are not retained`
        : noItems(call),
    items: seen.map((p) => {
      const url = String(p.url);
      return {
        kind: "image" as const,
        key: url,
        title: str(p.title) ?? (url.split("?")[0].split("/").at(-1) || url),
        url,
        meta: nonEmpty([hostname(url), str(p.result), p.width ? `${p.width}×${p.height}` : undefined]),
      };
    }),
  };
}

export function readWeb(call: EvidenceCall, responseBodies: readonly unknown[]): EvidenceResult {
  if (call.tool === "exa_images") return readPictures(call, responseBodies);
  const pages = new Map<string, EvidenceItem>();
  for (const body of responseBodies) {
    const b = obj(body);
    if (!b) continue;
    if (call.tool === "firecrawl_scrape") {
      const data = obj(b.data);
      const options = obj(call.args.pdf);
      const metadata = obj(data?.metadata);
      const url = str(metadata?.url) ?? str(metadata?.sourceURL) ?? str(call.args.url);
      if (data && options && typeof options.maxPages === "number") {
        const pdf = pdfPages(data, { maxPages: options.maxPages, blocks: options.blocks === true });
        for (const page of pdf.pages) {
          const key = "page-" + page.number;
          pages.set(key, {
            kind: "page", key, title: `PDF page ${page.number}`,
            url: url ? url.split("#", 1)[0] + "#page=" + page.number : undefined,
            excerpt: excerpt(page.markdown, 320),
            meta: page.layout.length ? [plural(page.layout.length, "layout block")] : [],
          });
        }
        if (!pdf.pages.length && str(data.markdown)) {
          pages.set("unpaginated", {
            kind: "page", key: "unpaginated", title: "Document text without physical page attribution",
            url, excerpt: excerpt(String(data.markdown), 320), meta: [],
          });
        }
        return {
          action: action(call), items: [...pages.values()],
          result: [pdf.pages.length ? plural(pdf.pages.length, "page") : "", ...pdf.warnings].filter(Boolean).join(" · "),
        };
      }
      if (url) addPage(pages, { url, title: metadata?.title });
    }
    for (const r of objs(b.results)) addPage(pages, r);
    for (const r of objs(b.search_results)) addPage(pages, r);
    for (const url of strs(b.citations)) addPage(pages, { url });
    for (const url of strs(b.links)) addPage(pages, { url });
    for (const item of objs(b.output)) {
      for (const r of objs(item.results)) addPage(pages, r);
      for (const r of objs(item.contents)) addPage(pages, r);
      for (const c of objs(item.content)) for (const note of objs(c.annotations)) addPage(pages, note);
    }
    for (const g of objs(obj(b.output)?.grounding)) {
      for (const c of objs(g.citations)) addPage(pages, c);
    }
  }
  return {
    action: action(call),
    result: failedCall(call) ? undefined : pages.size ? plural(pages.size, "page") : noItems(call),
    items: [...pages.values()],
  };
}
