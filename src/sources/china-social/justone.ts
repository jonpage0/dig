import { Effect, Schema } from "effect";
import { failed, defineAction, outcome, type ActionContext } from "../../core/plugin.ts";
import { justOneGet, type Params } from "../shared/justone.ts";

type Row = Record<string, unknown>;
const obj = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
const rows = (v: unknown) => Array.isArray(v) ? v.map(obj) : [];
function text(v: unknown, size = 400) {
  if (typeof v !== "string" && typeof v !== "number") return;
  return String(v).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, size) || undefined;
}
const date = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/));
const trendSchema = Schema.Struct({
  platform: Schema.Literals(["douyin", "baidu", "wechat"]),
  keywords: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(50)))
    .check(Schema.isMinLength(1), Schema.isMaxLength(5))),
  since: Schema.optionalKey(date), until: Schema.optionalKey(date), date: Schema.optionalKey(date),
  device: Schema.optionalKey(Schema.Literals(["ALL", "PC", "MOBILE"])),
  range: Schema.optionalKey(Schema.Literals(["3d", "7d", "30d"])),
  page: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 }))),
  limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
});

function validDate(input: string) {
  const ms = Date.parse(input + "T00:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === input;
}

function fetchData(path: `/api/${string}`, params: Params, ctx: ActionContext) {
  return Effect.gen(function* () {
    const r = yield* justOneGet(path, params, ctx);
    if (!r.ok) return { error: r.cancelled ? outcome("cancelled", r.error) : failed(r.error) };
    if (r.payload.data === null) return { error: outcome("empty", "Just One returned no data. Coverage unknown.") };
    if (r.payload.data === undefined) return { error: failed("Just One response lacks data.") };
    return { data: r.payload.data };
  });
}

export const chinaTrendsAction = defineAction({
  name: "china_social_trends",
  description: "Use Just One for 1–5 Douyin keyword series (since/until), a national Baidu keyword index (date), or WeChat breakout articles (date/range).",
  schema: trendSchema,
  execute: (a, ctx) => Effect.gen(function* () {
    const keywords = a.keywords?.map(k => k.trim()) ?? [];
    if (keywords.some(k => !k || k.includes(",")) || new Set(keywords.map(k => k.toLowerCase())).size !== keywords.length)
      return failed("Use distinct, nonblank keywords without commas.");
    if ([a.since, a.until, a.date].some(d => d !== undefined && !validDate(d))) return failed("Choose real calendar dates in YYYY-MM-DD format.");
    const base = { provider: "justone", platform: a.platform };
    if (a.platform !== "wechat" && (a.page || a.limit || a.range)) return failed("page, limit and range apply to WeChat rankings only.");
    if (a.platform !== "douyin" && (a.since || a.until)) return failed("since and until apply to Douyin only.");
    if (a.platform !== "baidu" && a.device) return failed("device applies to Baidu only.");
    if (a.platform === "douyin") {
      if (!keywords.length || a.date || !a.since || !a.until || a.since > a.until)
        return failed("Douyin requires keywords, since and until in date order, without date.");
      const params = { since: a.since, until: a.until, ...(keywords.length === 1 ? { keyword: keywords[0] } : { keywords: keywords.join(",") }) };
      const response = yield* fetchData("/api/douyin-index/get-keyword-trends/v1", params, ctx);
      if (response.error) return response.error;
      const data = obj(response.data);
      if (!Array.isArray(data.items)) return failed("Missing Douyin index series.");
      const expected = 1 + (Date.parse(a.until) - Date.parse(a.since)) / 86400000;
      const items = rows(data.items).map(item => {
        const dates = new Set<string>();
        const series = [];
        for (const point of rows(item.points)) {
          const day = text(point.date)?.slice(0, 10);
          if (!day || !validDate(day) || day < params.since || day > params.until || dates.has(day)) continue;
          if (point.search_index == null && point.composite_index == null) continue;
          dates.add(day);
          series.push([day, point.search_index ?? null, point.composite_index ?? null]);
        }
        return { keyword: text(item.keyword), days: dates.size, expected, latest: series.sort((x, y) =>
          String(x[0]).localeCompare(String(y[0]))).slice(-30) };
      });
      const missing = keywords.filter(k => !items.some(item => item.keyword?.toLowerCase() === k.toLowerCase()));
      const partial = missing.length || items.some(item => item.days !== expected);
      return outcome(!items.length ? "empty" : partial ? "partial" : "success",
        "Douyin Index · Just One · inclusive China dates. Points are [date, search index, composite index]. " +
        "Indices are not query counts. Missing dates or keywords are unknown. Showing at most the last 30 days per series.",
        { ...base, since: a.since, until: a.until, items, missing });
    }
    if (a.platform === "baidu") {
      if (!a.date || keywords.length !== 1 || keywords[0].length > 20)
        return failed("Baidu requires date and one keyword of at most 20 characters.");
      const dateNow = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
      if (a.date >= dateNow) return failed("Baidu needs a past date in China.");
      const params = { keyword: keywords[0], date: a.date, regionScope: "NATIONAL", device: a.device ?? "ALL" };
      const response = yield* fetchData("/api/baidu-index/get-keyword-index/v1", params, ctx);
      if (response.error) return response.error;
      const data = obj(response.data);
      if (data.searchIndex == null || (data.keyword && data.keyword !== params.keyword) ||
          (data.date && text(data.date)?.slice(0, 10) !== params.date)) return failed("Missing or mismatched Baidu index result.");
      return outcome("success", "Baidu · Just One · national search index for one China calendar day. Index units differ from Douyin.",
        { ...base, ...params, searchIndex: data.searchIndex });
    }
    if (a.keywords) return failed("WeChat ranks articles relative to an account's usual readership. Omit keywords.");
    if (a.page && a.page > 1 && !a.date) return failed("Pin the ranking date before paging through WeChat results.");
    const params = { date: a.date, range: a.range ?? "7d", page: a.page ?? 1 };
    const response = yield* fetchData("/api/weixin/get-low-follower-viral-articles/v1", params, ctx);
    if (response.error) return response.error;
    const data = obj(response.data);
    if (!Array.isArray(data.list)) return failed("Missing WeChat breakout ranking.");
    const articles = rows(data.list).map(r => ({
      rank: r.rank_no, title: text(r.title), account: text(r.wx_name), published: text(r.pub_time),
      url: articleLink(text(r.art_url, 2000) ?? ""), reads: r.read_num, baseline: r.account_read_base,
      multiple: r.boost_ratio, likes: r.like_num, shares: r.share_num,
    })).filter(item => item.title && item.url);
    const mismatch = a.date && data.stat_date && a.date !== data.stat_date;
    return outcome(!data.list.length ? "empty" : !articles.length ? "failed" :
      mismatch || articles.length < data.list.length ? "partial" : "success",
      "WeChat · Just One · unusual readership compared with each account’s baseline. Counts may be capped. " +
      "Pin statDate and range when paging. Open an article with china_social_read." +
      (mismatch ? " The returned date differs from the request." : ""),
      { ...base, statDate: data.stat_date, range: data.range, page: data.page, hasMore: data.has_more,
        returned: data.list.length, items: articles.slice(0, a.limit ?? 8) });
  }),
});

// Only public article IDs or a canonical WeChat share slug leave the machine.
export function articleLink(input: string): string | undefined {
  try {
    const url = new URL(input);
    if (!["http:", "https:"].includes(url.protocol) || url.hostname !== "mp.weixin.qq.com" ||
      url.port || url.username || url.password) return;
    if (/^\/s\/[\w-]{6,160}$/.test(url.pathname)) return "https://mp.weixin.qq.com" + url.pathname;
    if (url.pathname !== "/s") return;
    const fields = new URLSearchParams();
    for (const name of ["__biz", "mid", "idx", "sn"]) {
      const v = url.searchParams.get(name);
      if (!v || !/^[\w=+-]{1,128}$/.test(v) || url.searchParams.getAll(name).length !== 1) return;
      fields.set(name, v);
    }
    return "https://mp.weixin.qq.com/s?" + fields;
  } catch { return; }
}

const readSchema = Schema.Struct({
  platform: Schema.Literals(["wechat", "xiaohongshu", "bilibili", "zhihu", "douyin", "weibo", "kuaishou"]),
  target: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000)).annotate({
    description: "Public item ID or full platform permalink. WeChat requires an article URL. Zhihu accepts column articles only.",
  }),
});

type Read = typeof readSchema.Type;
type Lookup = { path: `/api/${string}`; params: Params; url?: string; id?: string };

// Never ask a provider to fetch a caller-selected host. All routes except
// canonical WeChat articles accept only an identifier.
function lookup({ platform, target }: Read): Lookup | undefined {
  const input = target.trim();
  if (platform === "wechat") {
    const url = articleLink(input);
    return url ? { path: "/api/weixin/get-article-detail/v6", params: { articleUrl: url }, url } : undefined;
  }
  let url: URL | undefined;
  if (/^https?:\/\//i.test(input)) {
    try { url = new URL(input); } catch { return; }
    if (url.port || url.username || url.password) return;
  }
  const extract = (domain: string, pattern: RegExp, valid: RegExp) => {
    if (!url) return valid.test(input) ? input : undefined;
    if (url.hostname !== domain && !url.hostname.endsWith("." + domain)) return;
    const id = pattern.exec(url.pathname)?.[1];
    return id && valid.test(id) ? id : undefined;
  };
  const numeric = /^[1-9]\d{0,24}$/;
  switch (platform) {
    case "xiaohongshu": {
      const id = extract("xiaohongshu.com", /^\/(?:explore|discovery\/item)\/(\w+)\/?$/, /^[a-f0-9]{24}$/i);
      if (id) return { path: "/api/xiaohongshu/get-note-detail/v1", params: { noteId: id }, id,
        url: "https://www.xiaohongshu.com/explore/" + id };
      break;
    }
    case "bilibili": {
      const id = extract("bilibili.com", /^\/video\/(\w+)\/?$/, /^BV[a-zA-Z0-9]{10}$/);
      if (id) return { path: "/api/bilibili/get-video-detail/v2", params: { bvid: id }, id, url: "https://www.bilibili.com/video/" + id };
      break;
    }
    case "zhihu": {
      const id = extract("zhuanlan.zhihu.com", /^\/p\/(\d+)\/?$/, numeric);
      if (id) return { path: "/api/zhihu/get-column-article-detail/v1", params: { id }, id, url: "https://zhuanlan.zhihu.com/p/" + id };
      break;
    }
    case "douyin": {
      const id = extract("douyin.com", /^\/(?:video|note)\/(\d+)\/?$/, numeric)
        ?? extract("iesdouyin.com", /^\/share\/video\/(\d+)\/?$/, numeric);
      if (id) return { path: "/api/douyin/get-video-detail/v2", params: { videoId: id }, id, url: "https://www.douyin.com/video/" + id };
      break;
    }
    case "weibo": {
      const id = extract("weibo.com", /^\/(?:\d+|detail)\/(\w+)\/?$/, /^[a-zA-Z0-9]{6,24}$/);
      if (id) return { path: "/api/weibo/get-weibo-detail/v1", params: { id }, id, url: url && url.origin + url.pathname };
      break;
    }
    case "kuaishou": {
      const id = extract("kuaishou.com", /^\/short-video\/([\w-]+)\/?$/, /^[\w-]{5,50}$/);
      if (id) return { path: "/api/kuaishou/get-video-detail/v2", params: { videoId: id }, id, url: "https://www.kuaishou.com/short-video/" + id };
    }
  }
}

function article(platform: Read["platform"], data: unknown, id?: string) {
  const d = obj(data);
  switch (platform) {
    case "wechat":
      return { title: d.title, content: d.text ?? d.digest, author: d.name ?? d.author, date: d.pub_time, article: d.article_url };
    case "xiaohongshu": {
      const p = rows(data).flatMap(entry => rows(entry.note_list)).find(entry => entry.id === id);
      return { id: p?.id, title: p?.title, content: p?.desc, author: obj(p?.user).nickname, date: p?.time,
        engagement: { likes: p?.liked_count, comments: p?.comments_count, saves: p?.collected_count } };
    }
    case "bilibili": {
      const p = obj(d.videoData);
      const s = obj(p.stat);
      return { id: p.bvid ?? d.bvid, title: p.title, content: p.desc, author: obj(p.owner).name, date: p.pubdate,
        engagement: { views: s.view, comments: s.reply, likes: s.like }, aid: p.aid ?? d.aid, cid: p.cid ?? d.cid };
    }
    case "zhihu":
      return { id: d.id, title: d.title, content: d.content ?? d.excerpt, author: obj(d.author).name, date: d.created };
    case "douyin": {
      const p = obj(d.aweme_detail), s = obj(p.statistics);
      return { id: p.aweme_id, title: p.item_title, content: p.desc ?? p.caption,
        author: obj(p.author).nickname, date: p.create_time, engagement: { likes: s.digg_count, comments: s.comment_count } };
    }
    case "weibo": {
      const p = obj(d.status);
      return { id: [p.mid, p.id, p.bid].find(v => text(v) === id), content: p.raw_text ?? p.text,
        author: obj(p.user).screen_name, date: p.created_at, engagement: { likes: p.attitudes_count, comments: p.comments_count } };
    }
    case "kuaishou": {
      const p = rows(d.photos).find(p => text(p.photo_id) === id || text(p.originalPhotoId) === id);
      return { id: p && id, content: p?.caption, author: p?.user_name, date: p?.time ?? p?.timestamp,
        engagement: { views: p?.view_count, likes: p?.like_count, comments: p?.comment_count } };
    }
  }
}

export const chinaReadAction = defineAction({
  name: "china_social_read",
  description: "Inspect a public WeChat or Zhihu article, Xiaohongshu note, Weibo post or Bilibili, Douyin or Kuaishou video metadata via Just One.",
  schema: readSchema,
  execute: (a, ctx) => Effect.gen(function* () {
    const target = lookup(a);
    if (!target) return failed("Use a public item ID or the platform's full permalink. WeChat needs an article URL. Short redirects are unsupported.");
    const response = yield* fetchData(target.path, target.params, ctx);
    if (response.error) return response.error;
    const p = article(a.platform, response.data, target.id);
    if (target.id && text(p.id) !== target.id) return failed("The returned item could not be matched to the requested ID.");
    const title = text(p.title), content = text(p.content, 4000);
    if (!title && !content) return failed("Just One returned neither title nor readable text.");
    return outcome("success", `${a.platform} · Just One API · ${title ?? target.id ?? "article"}\n` +
      "The excerpt only covers returned text or metadata. Read the saved original for full detail. No video playback.",
      { platform: a.platform, provider: "justone", url: target.url, id: target.id, title, author: text(p.author),
        publishedAsReported: p.date, excerpt: content, engagement: p.engagement, aid: p.aid, cid: p.cid });
  }),
});
