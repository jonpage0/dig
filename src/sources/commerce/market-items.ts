import { asRecord, asArray } from "./helpers.ts";

export const MARKETS = ["aliexpress", "taobao", "tmall", "1688", "jd", "xianyu"] as const;
export type Market = typeof MARKETS[number];
export type Provider = "justone" | "nexscope";
export type Row = Record<string, unknown>;
export const obj = (v: unknown): Row => asRecord(v) ?? {};
export const rows = (v: unknown) => asArray(v).map(obj);
export const present = (data: Row) => Object.fromEntries(Object.entries(data)
  .filter(([, v]) => v != null && v !== "" && (!Array.isArray(v) || v.length > 0) &&
    (typeof v !== "object" || Object.keys(v).length > 0)));
export const flag = (v: unknown) => typeof v === "boolean" ? v : undefined;
export function value(...parts: unknown[]): string | undefined {
  for (const v of parts) {
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
    if (typeof v === "string" && v.trim()) return v.replace(/<[^>]{1,160}>/g, " ").replace(/\s+/g, " ").trim().slice(0, 600);
  }
  return undefined;
}

export function link(input: unknown): string | undefined {
  if (typeof input !== "string" || !input.trim()) return;
  try {
    const url = new URL(input.startsWith("//") ? "https:" + input : input);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password && url.href.length <= 1500) return url.href;
  } catch { /* Not a complete product URL. */ }
}
export const labels = (v: unknown) => asArray(v).map(entry => value(entry, obj(entry).text, obj(entry).name))
  .filter((s): s is string => !!s).slice(0, 12);
export const idOf = (v: unknown) => {
  if (typeof v === "number" && !Number.isSafeInteger(v)) return;
  const id = value(v);
  return id && /^[1-9]\d{0,29}$/.test(id) ? id : undefined;
};
export const isTaobao = (market: Market) => market === "taobao" || market === "tmall";

export function productUrl(market: Market, id: string, site?: string): string {
  switch (market) {
    case "taobao": return "https://item.taobao.com/item.htm?id=" + id;
    case "tmall": return "https://detail.tmall.com/item.htm?id=" + id;
    case "aliexpress": return `https://www.aliexpress.${site === "US" ? "us" : "com"}/item/${id}.html`;
    case "1688": return "https://detail.1688.com/offer/" + id + ".html";
    case "jd": return "https://item.jd.com/" + id + ".html";
    case "xianyu": return "https://www.goofish.com/item?id=" + id;
  }
}

/** Absent is different from conflicting or unusable selection parameters. */
export function selectedOption(params: URLSearchParams, keys = ["skuId", "sku_id", "skuIdStr"]) {
  const all = keys.flatMap(k => params.getAll(k));
  if (!all.length) return undefined;
  return all.length === 1 && /^[1-9]\d{0,29}$/.test(all[0]) ? all[0] : null;
}

// Parse locally. The provider gets a clean identifier (Nexscope AliExpress gets a canonical URL).
export function parseListing(input: string): { market: Market; id: string; site?: string } | undefined {
  const url = link(input);
  if (!url) return;
  const { hostname, pathname, port, searchParams } = new URL(url);
  if (port) return;
  const domain = (host: string) => hostname === host || hostname.endsWith("." + host);
  const byId = (market: Market, raw: unknown, site?: string) => {
    const id = idOf(raw);
    return id ? { market, id, site } : undefined;
  };
  if (domain("aliexpress.com") || domain("aliexpress.us")) {
    return byId("aliexpress", pathname.match(/^\/(?:i|item)\/(\d+)\.html\/?$/)?.[1], domain("aliexpress.us") ? "US" : "GLO");
  }
  if (domain("1688.com")) return byId("1688", pathname.match(/^\/offer\/(\d+)\.html\/?$/)?.[1]);
  if (domain("jd.com")) return byId("jd", pathname.match(/^\/(?:product\/)?(\d+)\.html\/?$/)?.[1]);
  if (searchParams.getAll("id").length !== 1) return;
  if (domain("goofish.com") && pathname === "/item") return byId("xianyu", searchParams.get("id"));
  if (!/^\/(?:item|detail)\.htm$/.test(pathname)) return;
  if (domain("tmall.com")) return byId("tmall", searchParams.get("id"));
  if (domain("taobao.com")) return byId("taobao", searchParams.get("id"));
}

export function tiers(input: unknown) {
  return rows(input).map(r => present({
    from: value(r.begin_num, r.beginAmount, r.startQuantity, r.quantityBegin),
    through: value(r.end_num, r.endAmount, r.endQuantity),
    price: value(r.price),
  })).filter(r => r.price != null).slice(0, 12);
}

export function supplierCard(info: Row) {
  const location = obj(info.location);
  return present({
    name: value(info.company_name, info.shop_name, info.companyName, info.shopName, info.sellerName, info.name),
    shopId: value(info.shop_id, info.shopId),
    memberId: value(info.seller_member_id, info.member_id, info.memberId, info.sellerMemberId),
    sellerId: value(info.seller_id, info.seller_user_id, info.sellerId, info.user_id),
    url: link(info.shop_url ?? info.factory_url ?? info.shopUrl ?? info.url),
    location: value(info.location_str, info.location, info.sellerLoc) ?? (labels(info.location).join(" ") ||
      [location.province, location.city].filter(Boolean).join(" ")),
    businessType: value(info.biz_type, info.businessType), years: value(info.shop_years, info.tpYear),
    factory: flag(info.is_factory ?? info.isFactory), superFactory: flag(info.super_factory ?? info.is_super_factory),
    inspection: flag(info.factory_inspection), level: value(info.factory_level), repurchase: value(info.shop_repurchase_rate),
    responseRate: value(info.response_rate), tags: labels(info.service_tags), products: labels(info.product_tags),
  });
}

export interface Listing {
  id: string;
  title: string;
  url: string;
  market: Market;
  [k: string]: unknown;
}

export function listing(market: Market, r: Row, provider: Provider): Listing | undefined {
  const ali = market === "aliexpress";
  const fish = market === "xianyu";
  const main = obj(obj(obj(r.data).item).main);
  const item = fish ? obj(main.exContent) : ali && asRecord(r.item) ? obj(r.item) : r;
  const id = idOf(item.itemId ?? item.item_id ?? item.offerId ?? item.productId ?? item.product_id ?? item.id);
  const title = value(item.itemName, item.title, item.subject, item.productTitle, obj(item.title).displayTitle, item.name);
  if (!id || !title) return;
  const rawUrl = link(item.product_url ?? item.itemUrl ?? item.auctionURL ?? item.productUrl ?? item.url ?? item.detailUrl);
  const observed = rawUrl && parseListing(rawUrl);
  // The search API returns itemType "b" for both marketplaces. Use the
  // listing URL when available and the seller classification for v1 cards.
  const storeType = value(item.userType);
  const site = isTaobao(market) ? (observed && isTaobao(observed.market) ? observed.market
    : storeType === "1" ? "tmall" : storeType === "0" ? "taobao" : market) : market;
  if (market === "tmall" && site !== "tmall") return;
  const defaultSku = obj(obj(item.sku).def);
  const price = obj(item.price_info);
  const shop = obj(item.shopInfo);
  const summary = obj(item.sale_info);
  const displayed = obj(item.priceShow);
  const offer = obj(item.saleInfo);
  const tierPrices = tiers(item.quantity_prices ?? offer.priceRanges ?? item.priceRanges);
  const pic = item.picUrlFull ?? item.img ?? item.imgUrl ?? item.pic_path ?? item.image ?? item.imageUrl ?? item.picUrl ?? item.mainImage;
  const image = link(pic) ?? (market === "jd" && typeof pic === "string" && pic.startsWith("jfs/")
    ? link("https://img10.360buyimg.com/n1/" + pic) : undefined);
  const fishPrice = fish ? rows(item.price).map(p => value(p.text)).filter(Boolean).join("") : undefined;
  const displayPrice = value(fishPrice, item.priceYuanDouble, defaultSku.price, price.wholesale_price, displayed.price,
    item.price, item.productPrice, item.priceText, item.salePrice, obj(item.price).displayPrice, obj(item.prices).current);
  const seller = market === "1688" ? supplierCard({ ...item, ...obj(item.seller), ...obj(item.shop_info), ...shop })
    : present({ name: value(item.shopName, item.nick, shop.title, item.storeName, obj(item.store).name),
      shopId: value(item.shopId, item.storeId), sellerId: value(item.userId, item.sellerId), url: link(shop.url ?? item.storeUrl),
      location: value(item.itemLoc, item.sellerLoc, item.procity, item.area) });
  return {
    id, title, market: site, url: productUrl(site, id, observed && observed.id === id ? observed.site : undefined),
    ...present({
      image,
      currency: value(item.currency, item.currencyCode, displayed.unit) ?? (ali ? undefined : "CNY"),
      price: displayPrice, promotion: value(defaultSku.promotionPrice, item.discntPriceYuan, item.priceZKYuanDouble, item.promotionPrice),
      originalPrice: value(price.origin_price, item.originalPrice, item.oriPrice),
      wholesaleTiers: tierPrices, minOrder: value(item.moq, item.quantity_begin, item.startQuantity, offer.minOrderQuantity),
      unit: value(item.unit, item.offerUnit), onePiecePrice: value(item.retailPrice, offer.retailPrice),
      sold: value(item.realSales, item.sales, item.totalSold, item.sold, item.tradeAmount, summary.sale_quantity),
      buyers: value(item.orderPayUV), orders: value(summary.orders_count, summary.orders_count_30days, item.orders),
      rating: value(item.averageStarRate, item.rating_star, item.rating, item.starRating),
      tags: labels(item.tags ?? item.icons), sponsored: flag(item.is_ad ?? item.sponsored) ?? (item.p4pLabel ? true : undefined),
      seller, shipping: value(r.delivery, item.shipping, item.delivery),
      ...(market === "1688" && provider === "nexscope" ? {
        sold7d: value(item.saleCount7d), sold30d: value(item.saleCount30d), orders7d: value(item.orderCount7d),
        orders30d: value(item.orderCount30d),
      } : {}),
    }),
  };
}
