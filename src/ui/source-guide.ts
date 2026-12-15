import { absTime, callOutcome } from "./format.ts";

export interface SourceGuideEntry {
  readonly tasks: readonly string[];
  readonly example: string;
}

export const SOURCE_GUIDES: Record<string, SourceGuideEntry> = {
  exa: {
    tasks: [
      "Web discovery, dynamic highlights, page extraction, similar pages, and Exa 3.0 deep/auto synthesis.",
      "Snapshot reads of stored page content at a chosen date; these do not reconstruct historical rankings.",
    ],
    example:
      "Use Dig and Exa to find primary sources for [question]. Keep the source text and save a report.",
  },
  wayback: {
    tasks: [
      "List the Internet Archive’s captures of a page, its host or its domain, and see when its content changed.",
      "Read what a page said on a date, or recover the page behind a dead link; each read gives the capture’s time and how far it is from the date asked for.",
    ],
    example:
      "Use Dig and the Wayback Machine to show how [page] described [topic] in [year] and how that changed. Quote each capture with its date and address.",
  },
  github: {
    tasks: [
      "Find and compare repositories, releases and maintenance activity.",
      "Inspect a repository and read source files at an exact revision.",
    ],
    example:
      "Use Dig to compare GitHub repositories for [need]. Inspect the strongest candidates and explain the evidence and limits.",
  },
  deepwiki: {
    tasks: [
      "Explore a public repository’s generated documentation.",
      "Ask codebase questions and identify source files to verify.",
    ],
    example:
      "Use Dig and DeepWiki to explain how [repository] implements [feature], then identify what needs checking in its source.",
  },
  hackernews: {
    tasks: [
      "Search stories, Ask HN, Show HN and comments.",
      "Read a specific story and its comment tree with explicit page limits.",
    ],
    example:
      "Use Dig to read this Hacker News thread: [URL]. Explain the strongest arguments and what the comments do not establish.",
  },
  papers: {
    tasks: [
      "Find papers, related work, citations and supporting passages.",
      "Read available full text, PDFs and sections through the configured Papers tools.",
    ],
    example:
      "Use Dig Papers to find research on [question]. Separate paper findings from your interpretation and retain the evidence.",
  },
  youtube: {
    tasks: [
      "Find videos and check creator claims against saved transcripts. Local captions and the optional hosted transcript route remain available.",
      "Analyze supplied public YouTube videos with Gemini 3.8 Flash as the standard deeper method; choose Gemini 4 Argon for harder reasoning.",
      "Focus on intervals, compare up to ten videos and ask follow-up questions.",
    ],
    example:
      "Use Dig’s YouTube method to inspect [public YouTube URL] and separate observed claims from interpretation.",
  },
  video: {
    tasks: [
      "Ask a focused visual question about a supplied video or bounded clip directly in the conversation; no dig or report is required.",
      "Send the media to Elorian Glimpse for model-generated analysis, then check important claims against the original.",
    ],
    example:
      "Use Dig’s Video analysis tool to inspect [video or local project file] for [specific visual question]. State the clip coverage and distinguish observed details from interpretation.",
  },
  evidence: {
    tasks: [
      "Suggest a reading order when a supplied shortlist is burdensome to compare. A few obvious candidates usually need no extra call.",
      "Compare each supplied excerpt with an optional claim; relevant contradictions deserve attention alongside supporting evidence.",
      "Send only the selected text to TypeSafe Jev (`jev-latest`). Every candidate remains available; scores and confidence guide reading and do not establish truth.",
    ],
    example:
      "Use Dig’s optional Evidence ranking helper to prioritize these supplied excerpts for [question]. Keep every candidate, include contradictions, and explain which originals still need reading.",
  },
  x: {
    tasks: [
      "Weigh claims with X judge, discover broadly with X breadth, or inspect exact posts.",
      "Follow a conversation outward with X trace: who is replying, who they are and what they point to.",
      "Combine ScrapeCreators web search, X’s own API and surgical Grok passes; inspect post images directly, read threads and Communities, or use optional sign-in for bookmarks and likes.",
    ],
    example:
      "Use Dig X judge to examine what practitioners are saying about [topic]. Read the original posts behind the important claims.",
  },
  reddit: {
    tasks: [
      "Find public Reddit discussions.",
      "Read thread comments and separate anecdotes from corroborated claims.",
    ],
    example:
      "Use Dig Reddit to investigate firsthand experiences with [topic], including contrary experiences.",
  },
  "tikhub-reddit": {
    tasks: [
      "Explore subreddit context and advanced Reddit discovery.",
      "Enrich selected posts and read comment pages with collapsed replies.",
    ],
    example:
      "Use Dig TikHub Reddit to investigate [topic] in [subreddit] and retain the relevant discussions.",
  },
  tiktok: {
    tasks: [
      "Search public videos and Top results, including photo posts.",
      "Inspect exact videos or photo posts, creator feeds, returned transcripts and selected comment replies.",
    ],
    example:
      "Use Dig TikTok to find public examples of [topic] and inspect comments on the strongest matches.",
  },
  instagram: {
    tasks: [
      "Read exact public Instagram posts, profiles, creator feeds and reels.",
      "Inspect available comments, selected replies and short AI speech transcripts; preserve carousel media identities.",
    ],
    example:
      "Use Dig Instagram to inspect [public post URL], its caption and available comments.",
  },
  facebook: {
    tasks: [
      "Read public posts, profiles, groups and events.",
      "Search available videos and inspect supported transcripts and comments.",
    ],
    example:
      "Use Dig Facebook to check the latest public notices from [official page] about [topic]. Preserve timestamps and coverage limits.",
  },
  threads: {
    tasks: [
      "Read public Threads posts and replies.",
      "Inspect an account’s returned posts without assuming complete history.",
    ],
    example:
      "Use Dig Threads to inspect [post or account] and report what its returned posts establish.",
  },
  linkedin: {
    tasks: [
      "Inspect public professional and company information.",
      "Read supported public posts and their context.",
    ],
    example:
      "Use Dig LinkedIn to check the public evidence for [company or professional question].",
  },
  telegram: {
    tasks: [
      "Read public Telegram channel and post previews.",
      "Keep claims tied to their original public messages.",
    ],
    example:
      "Use Dig Telegram to inspect public posts from [channel] about [topic].",
  },
  "china-social": {
    tasks: [
      "Discover public material across supported Chinese social platforms.",
      "Inspect original posts; provider coverage and alternative backends remain explicit.",
    ],
    example:
      "Use Dig China social to find firsthand examples of [topic] on [platform], and retain the original evidence.",
  },
  polymarket: {
    tasks: [
      "Discover markets and compare implied probabilities and liquidity.",
      "Read token price history and resolution details; prices describe market beliefs.",
    ],
    example:
      "Use Dig Polymarket to inspect [market] and its price history. Separate market pricing from factual evidence.",
  },
  commerce: {
    tasks: [
      "Read Amazon product information, offers and reviews.",
      "Inspect available price/rank history through the configured history provider.",
    ],
    example:
      "Use Dig Commerce to inspect [product] and compare its current details with available price history.",
  },
  "tiktok-ads": {
    tasks: [
      "Explore TikTok Creative Center analytics.",
      "Read the separate public Ad Library and keep the two datasets distinct.",
    ],
    example:
      "Use Dig TikTok ads to find examples for [category and market], identifying which dataset each finding comes from.",
  },
  "facebook-ads": {
    tasks: [
      "Find Meta Ad Library advertisers and creatives.",
      "Inspect ad dates and available transcripts without inferring campaign performance.",
    ],
    example:
      "Use Dig Facebook ads to examine [advertiser] and summarize the creative approaches in its available ads.",
  },
  "google-ads": {
    tasks: [
      "Find Google Ads Transparency Center advertisers and list their ads by region, date and format.",
      "Read the text, destination and dates of the ads an answer rests on without inferring campaign performance.",
    ],
    example:
      "Use Dig Google ads to examine the ads [advertiser] ran in [region] and quote the ones that answer [question].",
  },
  "linkedin-ads": {
    tasks: [
      "Search LinkedIn’s Ad Library by company, keyword, country and date.",
      "Read an ad’s text, payer and the targeting and impression ranges LinkedIn publishes, without inferring results.",
    ],
    example:
      "Use Dig LinkedIn ads to examine what [company] advertised on LinkedIn in [period] and summarize its messages.",
  },
  dataforseo: {
    tasks: [
      "Find listings from a public catalog photo with Google reverse image search.",
      "Research SERPs, keywords, rankings, backlinks and local businesses.",
      "Track search interest with Google Trends, see the ads a company runs on Google, and read app-store or Trustpilot reviews.",
      "Use the AI visibility method to compare brand mentions, citations and historical observations.",
    ],
    example:
      "Use Dig’s DataForSEO AI visibility method to compare [brand] with [competitors] on [platform, market and time window]. Confirm the paid scope before retrieving data.",
  },
  firecrawl: {
    tasks: [
      "Scrape a single public web page into clean Markdown, including JavaScript-rendered pages.",
      "Map URLs on a website with optional keyword relevance filtering before picking pages to read.",
    ],
    example:
      "Use Dig and Firecrawl to map [site] for [topic] and scrape the most relevant pages into a report.",
  },
  sec: {
    tasks: [
      "Search SEC EDGAR filings full text by keyword, form type, company and date range.",
      "List a company’s recent filings with direct archive links and inspect structured XBRL financial metrics.",
    ],
    example:
      "Use Dig and SEC EDGAR to inspect [company]’s latest 10-K and 10-Q filings and report its recent Revenues, NetIncomeLoss and Assets.",
  },
  "fl-ahca": { tasks: ["Compare Florida facility activity by procedure or look up published physician counts."], example: "Find Florida hospitals reporting a given inpatient procedure and year." },
  "fl-mqa": { tasks: ["Find Florida licenses, state disciplinary flags and national provider identifiers."], example: "Verify a Florida clinician’s license and cross-check the NPI." },
  "fl-insurance": { tasks: ["Search Florida health filings and retrieve issuer benefit-document links."], example: "Find the Florida filing and dated benefit summary for an individual-market plan." },
  bluesky: {
    tasks: [
      "Search public Bluesky posts by keyword, sort order, author, date window and language.",
      "Read full post threads with parent context and inspect public account profiles and recent posts.",
    ],
    example:
      "Use Dig and Bluesky to find public discussions about [topic] and inspect the strongest threads.",
  },
};

export interface SourceCallBrief {
  readonly at: string;
  readonly source?: string | null;
  readonly status: string;
  readonly tool: string;
}

export function latestSourceCalls(snapshot: {
  readonly items?: readonly { readonly calls?: readonly SourceCallBrief[] }[];
  readonly live?: readonly SourceCallBrief[];
}): Map<string, SourceCallBrief> {
  const latest = new Map<string, SourceCallBrief>();
  const all = [
    ...(snapshot.items ?? []).flatMap((item) => item.calls ?? []),
    ...(snapshot.live ?? []),
  ];
  for (const call of all) {
    const at = Date.parse(call.at);
    if (!call.source || !Number.isFinite(at)) continue;
    const prev = latest.get(call.source);
    if (!prev || at > Date.parse(prev.at)) latest.set(call.source, call);
  }
  return latest;
}

export function activityNote(call: SourceCallBrief | undefined): string {
  if (!call) return "No retained call to show. Configuration alone does not verify provider access.";
  return `Last retained call: ${callOutcome(call.status)} · ${absTime(call.at)} · ${call.tool}. This describes that call, not a current connection check.`;
}
