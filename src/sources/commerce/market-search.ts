import { Effect, Schema } from "effect";
import { defineAction, failed, outcome, type ActionContext } from "../../core/plugin.ts";
import { prepareCatalogImage } from "../shared/justone.ts";
import { asArray, asRecord } from "./helpers.ts";
import { marketBilling, marketFailure, marketRequest, recoverMarket, type MarketRequest } from "./market-client.ts";
import { flag, idOf, listing, MARKETS, obj, present, rows, supplierCard, value, type Market, type Provider, type Row } from "./market-items.ts";

const page = Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })));
const limit = Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 })));
const price = Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100_000_000 })));
const provider = Schema.optionalKey(Schema.Literals(["justone", "nexscope"]));
const searchSchema = Schema.Struct({
  marketplace: Schema.Literals(MARKETS),
  query: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  provider, page, limit,
  sort: Schema.optionalKey(Schema.Literals(["default", "sales", "price_asc", "price_desc", "newest"])),
  min_price: price, max_price: price,
  region: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[A-Z]{2}$/))),
  currency: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[A-Z]{3}$/))),
  locale: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[a-z]{2}_[A-Z]{2}$/))),
  max_moq: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1_000_000 }))),
  factory_only: Schema.optionalKey(Schema.Boolean),
  super_factory: Schema.optionalKey(Schema.Boolean),
  days: Schema.optionalKey(Schema.Literals([7, 30])),
});

const imageSchema = Schema.Struct({
  image_url: Schema.String.check(Schema.isMaxLength(1000)).annotate({
    description: "Public Alibaba CDN image or an unchanged Just One imageReference from commerce_prepare_image. Never use private links or files.",
  }),
  provider, page, limit,
  query: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(50))),
  factory_only: Schema.optionalKey(Schema.Boolean),
  strict: Schema.optionalKey(Schema.Boolean),
  min_price: price, max_price: price,
});

const supplierSchema = Schema.Struct({
  marketplace: Schema.Literals(["taobao", "tmall", "1688"]),
  kind: Schema.Literals(["factories", "profile", "catalog"]),
  query: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80))),
  member_id: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[\w.-]{1,100}$/))),
  seller_id: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[1-9]\d{0,29}$/))),
  shop_id: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[1-9]\d{0,29}$/))),
  page, limit,
  sort: Schema.optionalKey(Schema.Literals(["default", "sales", "price_asc", "price_desc", "repurchase", "newest"])),
});

type Search = typeof searchSchema.Type;
type Image = typeof imageSchema.Type;
type Supplier = typeof supplierSchema.Type;
type Plan = MarketRequest | string;
const priceOrder = (a: Search | Image) =>
  a.min_price !== undefined && a.max_price !== undefined && a.min_price > a.max_price;
const wholesaleSort = { default: "default", sales: "sales", price_asc: "price_up", price_desc: "price_down" };

export function searchPlan(a: Search): Plan {
  const market = a.marketplace, query = a.query.trim(), current = a.page ?? 1, sort = a.sort ?? "default";
  const hasPrice = a.min_price != null || a.max_price != null;
  if (!query) return "Provide a nonblank query.";
  if (priceOrder(a)) return "min_price must not exceed max_price.";
  if ((a.region || a.currency || a.locale) && (market !== "aliexpress" || a.provider === "nexscope"))
    return "region, currency and locale require AliExpress via Just One.";
  if (a.factory_only !== undefined || a.max_moq !== undefined || a.days !== undefined) {
    if (market !== "1688" || a.provider !== "nexscope") return "factory_only, max_moq and days require 1688 via Nexscope.";
  }
  if (a.super_factory !== undefined && (market !== "1688" || a.provider === "nexscope")) return "super_factory requires 1688 via Just One.";
  if (sort === "newest" && market !== "xianyu") return "newest applies to Xianyu only.";
  if (a.provider === "nexscope") {
    if (market === "aliexpress") {
      if (current > 20 || sort !== "default" || hasPrice) return "Nexscope AliExpress supports keyword, page 1–20 and limit. Use Just One for filters.";
      return { provider: "nexscope", path: "/aliexpress/productSearch", params: { keyword: query, pageNum: current, limit: a.limit ?? 8 } };
    }
    if (market !== "1688") return "Nexscope covers 1688 and AliExpress. Choose Just One for this market.";
    if (query.length > 50 || !/\p{Script=Han}/u.test(query)) return "Use a Chinese keyword up to 50 characters for 1688 via Nexscope.";
    const cycle = String(a.days ?? 30);
    return { provider: "nexscope", path: "/dl/productSearch", params: {
      keyWord: query, pageIndex: current, pageSize: Math.max(10, a.limit ?? 8),
      cycle, beginPrice: a.min_price, endPrice: a.max_price, endStartQuantity: a.max_moq,
      companyType: a.factory_only ? 2 : undefined,
      sortField: sort === "sales" ? "saleCount" + cycle + "d" : sort === "default" ? undefined : "price",
      sortType: sort === "default" ? undefined : sort === "price_asc" ? "asc" : "desc",
    }};
  }
  const common = { keyword: query, page: current };
  if (market === "xianyu") {
    if (hasPrice || sort === "sales") return "Xianyu supports default, newest or price sorting without price filters.";
    return { provider: "justone", path: "/api/xianyu/search-item-list/v1", params: { ...common, sort: sort === "default" ? "active" : sort } };
  }
  if (market === "jd") {
    if (hasPrice || sort !== "default") return "JD search accepts a keyword, page and limit.";
    return { provider: "justone", path: "/api/jd/search-item-list/v1", params: common };
  }
  if (sort === "newest") return "newest applies to Xianyu only.";
  if (market === "1688") return { provider: "justone", path: "/api/1688/search-item-list/v2", params: {
    ...common, pageSize: a.limit ?? 8, sort: wholesaleSort[sort],
    priceStart: a.min_price, priceEnd: a.max_price, isSuperFactory: a.super_factory,
  }};
  const bounds = { startPrice: a.min_price, endPrice: a.max_price };
  if (market === "aliexpress") return { provider: "justone", path: "/api/aliexpress/search-products/v1", params: {
    ...bounds, q: query, page: current, region: a.region ?? "US", locale: a.locale ?? "en_US", currency: a.currency ?? "USD",
    sort: { default: "default", sales: "salesDesc", price_asc: "priceAsc", price_desc: "priceDesc" }[sort],
  }};
  return { provider: "justone", path: "/api/taobao/search-item-list/v1", params: {
    ...bounds, ...common, tmall: market === "tmall",
    sort: { default: "_coefp", sales: "_sale", price_asc: "bid", price_desc: "_bid" }[sort],
  }};
}

function publicCatalogPhoto(input: string) {
  // Fixed public item-image paths. No custom hosts, account images, signed
  // URLs, data URIs, local files or arbitrary CDN paths.
  if (!/^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9_./!~+-]+(?:\?v=\d+)?$/.test(input) || input.includes("/.")) return;
  const u = new URL(input);
  const path = u.pathname;
  if (!/\.(?:jpe?g|png|webp)$/i.test(path)) return;
  if (u.hostname === "cdn.shopify.com" && /^\/s\/files\/(?:\d+\/){2,6}(?:files|products)\/[^/]+$/.test(path)) return u.href;
  if (u.search) return;
  if (u.hostname === "m.media-amazon.com" && /^\/images\/I\/[^/]+$/.test(path)) return u.href;
  if (u.hostname === "i.ebayimg.com" && /^\/images\/g\/[^/]+\/s-l\d+\.[a-z]+$/i.test(path)) return u.href;
}

function imageReference(input: string) {
  if (/^\/search\/imgextra\d*\/[\w-]{1,160}\.(?:png|jpe?g)$/i.test(input)) return input;
  try {
    const u = new URL(input);
    if (u.protocol === "https:" && !u.port && !u.username && !u.password && !u.search && !u.hash &&
      /\.(?:alicdn\.com|aliexpress-media\.com)$/i.test(u.hostname) && /\.(?:png|jpe?g)$/i.test(u.pathname)) return input;
  } catch { /* Unsupported reference. */ }
}

export const prepareImageAction = defineAction({
  name: "commerce_prepare_image",
  description: "Send one public Amazon, eBay or Shopify catalog photo URL to Just One for a standard 1688 image reference. Paid separately. Does not search.",
  schema: Schema.Struct({ image_url: Schema.String.check(Schema.isMaxLength(1000)) }),
  execute: ({ image_url }, ctx) => Effect.gen(function* () {
    const photo = publicCatalogPhoto(image_url);
    if (!photo) return failed("Use a public item photo on m.media-amazon.com, i.ebayimg.com or cdn.shopify.com. No private links, signed URLs or uploads.");
    const res = yield* prepareCatalogImage(photo, ctx);
    if (!res.ok) return marketFailure(res);
    const ref = obj(res.payload.data).image_url;
    if (typeof ref !== "string" || ref.length > 1000 || !imageReference(ref)) {
      return failed("No supported image reference returned. No search was made.");
    }
    return outcome("success", "Just One · catalog image prepared. Pass imageReference unchanged as image_url to commerce_image_search. A search is a separate paid call.",
      { provider: "justone", imageReference: ref });
  }),
});

function imagePlan(a: Image): Plan {
  if (priceOrder(a)) return "min_price must not exceed max_price.";
  if (a.query !== undefined && !a.query.trim()) return "Provide a nonblank refinement or omit query.";
  const ref = imageReference(a.image_url);
  if (!ref) return "Use a public HTTPS Alibaba CDN JPEG/PNG without parameters or the reference from commerce_prepare_image.";
  if (ref.startsWith("/") && a.provider === "nexscope") return "A Just One reference only works on its standard image search.";
  const common = { page: a.page ?? 1, pageSize: a.limit ?? 8, priceStart: a.min_price, priceEnd: a.max_price };
  if (a.provider === "nexscope") {
    if (a.strict !== undefined) return "strict image matching is available through Just One only.";
    return { provider: "nexscope", path: "/alibaba1688/imageSearch", params: {
      ...common, imageUrl: ref, keyword: a.query?.trim(), filter: a.factory_only ? "certifiedFactory" : undefined,
      priceStart: a.min_price?.toString(), priceEnd: a.max_price?.toString(),
    }};
  }
  return { provider: "justone", path: "/api/1688/search-item-by-image/v1", params: {
    ...common, imgUrl: ref, keywords: a.query?.trim(), isFactory: a.factory_only ? true : undefined, strictMode: a.strict,
  }};
}

function supplierPlan(a: Supplier): Plan {
  const sort = a.sort ?? "default", current = a.page ?? 1, query = a.query?.trim();
  if (a.query !== undefined && !query) return "Provide a nonblank keyword.";
  if (a.kind === "factories") {
    if (a.marketplace !== "1688" || !query || a.seller_id || a.member_id || a.shop_id ||
      !["default", "repurchase"].includes(sort)) return "Factory search needs marketplace=1688 and query, with optional default or repurchase sorting. Omit shop IDs.";
    return { provider: "justone", path: "/api/1688/search-factory/v1", params: {
      keyword: query, page: current, pageSize: a.limit ?? 8, sort: sort === "repurchase" ? "repurchase_rate" : "default",
    }};
  }
  if (a.kind === "profile" && (query || a.page !== undefined || a.sort || a.limit !== undefined)) {
    return "A profile takes only the marketplace and supplier identifiers.";
  }
  if (sort === "repurchase") return "repurchase sorting requires factories.";
  if (a.marketplace === "1688") {
    if (!a.member_id || a.seller_id || a.shop_id || query) return "1688 profile and catalog require member_id only as identifier, without query.";
    if (a.kind === "profile") return { provider: "justone", path: "/api/1688/get-shop-info/v1", params: { memberId: a.member_id } };
    return { provider: "justone", path: "/api/1688/get-shop-item-list/v1", params: {
      memberId: a.member_id, page: current, pageSize: a.limit ?? 8, sort: sort === "newest" ? "time_down" : wholesaleSort[sort],
    }};
  }
  if (!a.seller_id || !a.shop_id || a.member_id || query) return "Taobao/Tmall profile and catalog require seller_id and shop_id, without a keyword.";
  // The v2 shop module includes seller identifiers and separate delivery,
  // description and service scores. Never guess a shop from a similar name.
  if (a.kind === "profile" || sort.startsWith("price_")) return {
    provider: "justone", path: "/api/taobao/get-shop-item-list/v2", params: {
      userId: a.seller_id, shopId: a.shop_id, page: current,
      sort: sort === "price_asc" ? "price-asc" : sort === "price_desc" ? "price-des" : "sales-des",
    },
  };
  return {
    provider: "justone", path: "/api/taobao/get-shop-item-list/v3", params: {
      userId: a.seller_id, shopId: a.shop_id, page: current,
      sort: sort === "sales" ? "sales" : sort === "newest" ? "new" : "comprehensive",
    },
  };
}

function searchPage(data: Row, market: Market, backend: Provider, catalog: boolean) {
  const model = obj(data.model ?? obj(data.httpData).itemListModuleResponse);
  const result = obj(data.result);
  const page = obj(model.page);
  const business = backend === "nexscope" ? asRecord(data.data) ?? data : data;
  const items = backend === "nexscope"
    ? business.products ?? business.items ?? business.list ?? business.resultList
    : market === "1688" ? data.items
    : market === "aliexpress" ? result.resultList
    : market === "jd" ? data.products
    : market === "xianyu" ? data.resultList
    : catalog ? data.items ?? model.itemList : model.itemList;
  const totals = market === "aliexpress" ? obj(result.base) : market === "taobao" || market === "tmall" ? page : data;
  const total = value(totals.totalItems, totals.totalCount, totals.totalResults, data.totalCnt, business.total_count, business.totalCount, business.total);
  const pages = value(page.totalPages, data.totalPages, business.totalPage);
  const more = flag(data.has_next_page ?? data.hasNextPage ?? data.hasNext ?? obj(data.resultInfo).hasNextPage ?? business.hasMore);
  return { items, total, pages, more, error: model.success === false };
}

function renderPage(plan: MarketRequest, data: unknown, market: Market, limit: number, page: number,
                    kind: "search" | "image" | "catalog" | "factories") {
  const backend = plan.provider;
  const label = backend === "justone" ? "Just One API" : "Nexscope";
  const meta = { marketplace: market, provider: backend, kind, page, filters: plan.params };
  const scope = market === "taobao" && kind === "search" ? "Taobao and Tmall" : market;
  const banner = `${scope} · ${label} · ${kind} · page ${page}`;
  if (data === null) return outcome("empty", banner + "\nProvider returned null. Coverage unavailable. No absence or stock inference.", meta);
  const body = obj(data);
  const result = searchPage(body, market, backend, kind === "catalog");
  if (result.error || !Array.isArray(result.items)) return failed(banner + ": missing or malformed collection. Inspect the retained response.");
  const all: Row[] = [];
  for (const row of result.items) {
    const item = kind === "factories" ? supplierCard(obj(row)) : listing(market, obj(row), backend);
    if (item && (item.id || item.name || item.memberId)) all.push(item);
  }
  const items = all.slice(0, limit);
  const skipped = result.items.length - all.length;
  const inconsistent = !result.items.length && Number(result.total) > 0 && page === 1;
  const notes = [
    ...(inconsistent ? ["The first page was empty despite a nonzero reported total. Do not infer absence."] : []),
    ...(skipped ? [`${skipped} rows lacked a usable product or supplier identity.`] : []),
    ...(items.length < all.length ? [`Showing ${items.length} of ${all.length} usable rows. See the retained page before requesting more.`] : []),
    ...(market === "aliexpress" && backend === "justone" ? [`Requested ${plan.params.region}/${plan.params.currency}. Search cards may show only the default SKU's promotional price.`] : []),
    ...(kind === "image" ? ["Visual similarity is a lead. Confirm model, dimensions and variant separately."] : []),
    ...(market === "1688" ? ["Factory flags are marketplace claims. Confirm unit, order minimum and SKU price before comparing."] : []),
    ...(backend === "nexscope" && market === "1688" && kind === "search" ? ["Sales and order counts are estimates for their labeled windows."] : []),
  ];
  return outcome(inconsistent ? "partial" : skipped ? (items.length ? "partial" : "failed") : items.length ? "success" : "empty",
    [banner, `${items.length} results. See Details for IDs, links and reported prices.`, ...notes].join("\n"),
    { ...meta, ...present({ total: result.total, pages: result.pages, hasMore: result.more,
      nextPage: result.more === true || (result.more == null && result.pages && Number(result.pages) > page) ? page + 1 : undefined,
      imageId: value(body.imageId, obj(body.data).imageId) }), returned: result.items.length, skipped, items });
}

function search(a: Search, ctx: ActionContext, recoverId?: string) {
  return Effect.gen(function* () {
    const plan = searchPlan(a);
    if (typeof plan === "string") return failed(plan);
    const r = yield* marketRequest(plan, ctx, recoverId);
    return r.ok ? renderPage(plan, r.data, a.marketplace, a.limit ?? 8, a.page ?? 1, "search") : marketFailure(r);
  });
}

export const marketSearchAction = defineAction({
  name: "commerce_market_search",
  description: "Search AliExpress, Taobao (includes Tmall), Tmall only, 1688, JD or Xianyu by keyword via Just One, or explicitly choose Nexscope for AliExpress and 1688.",
  schema: searchSchema, billing: marketBilling, slow: true,
  execute: (a, ctx) => search(a, ctx),
  reconcile: (id, a, ctx) => recoverMarket(id, ctx, (resume, remote) => search(a, resume, remote)),
});

export const imageSearchAction = defineAction({
  name: "commerce_image_search",
  description: "Find similar 1688 offers by Alibaba CDN photo or a Just One image reference. Optional keyword and factory filters.",
  schema: imageSchema, billing: marketBilling,
  execute: (a, ctx) => Effect.gen(function* () {
    const plan = imagePlan(a);
    if (typeof plan === "string") return failed(plan);
    const reply = yield* marketRequest(plan, ctx);
    return reply.ok ? renderPage(plan, reply.data, "1688", a.limit ?? 8, a.page ?? 1, "image") : marketFailure(reply);
  }),
});

export const supplierAction = defineAction({
  name: "commerce_supplier",
  description: "Find 1688 factories or inspect a supplier profile or catalog on 1688, Taobao or Tmall via Just One.",
  schema: supplierSchema,
  execute: (a, ctx) => Effect.gen(function* () {
    const plan = supplierPlan(a);
    if (typeof plan === "string") return failed(plan);
    const r = yield* marketRequest(plan, ctx);
    if (!r.ok) return marketFailure(r);
    if (a.kind !== "profile") return renderPage(plan, r.data, a.marketplace, a.limit ?? 8, a.page ?? 1, a.kind);
    const data = obj(r.data);
    const wh = a.marketplace === "1688";
    if (r.data === null) return outcome("empty", "No supplier profile returned. This does not establish the shop is closed.");
    const shops = rows(obj(obj(data.httpData).shopListModuleResponse).shopList);
    const shop = wh ? data : shops.find(s => idOf(s.shopId) === a.shop_id && idOf(s.sellerId) === a.seller_id);
    if (!shop) return failed("No shop in the response matched both the requested shop and seller IDs.");
    const supplier = supplierCard(shop);
    if (!supplier.name && !supplier.memberId) return failed("No identifiable supplier in the Just One response.");
    if (wh && supplier.memberId && supplier.memberId !== a.member_id) return failed("The returned member ID differs from the requested supplier.");
    const ratings = wh ? asArray(shop.shop_ratings).map(x => present({
      label: value(obj(x).title, obj(x).type), score: value(obj(x).score), level: value(obj(x).level),
    })).slice(0, 12) : [
      { label: "Description match", score: value(shop.descriptionMatchScore) },
      { label: "Service", score: value(shop.serviceScore) },
      { label: "Delivery", score: value(shop.deliverScore) },
    ].filter(rating => rating.score !== undefined);
    return outcome("success", `${a.marketplace} · Just One API · ${supplier.name ?? a.member_id}\nMarketplace claims alone do not prove manufacturing origin.`, {
      marketplace: a.marketplace, provider: plan.provider, requested: plan.params, supplier, ratings,
    });
  }),
});
