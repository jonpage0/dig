import { Effect, Schema } from "effect";
import { defineAction, failed, outcome, type ActionContext } from "../../core/plugin.ts";
import { asArray, asRecord } from "./helpers.ts";
import { marketBilling, marketFailure, marketRequest, recoverMarket, type MarketRequest } from "./market-client.ts";
import { flag, idOf, isTaobao, labels, link, MARKETS, obj, parseListing, present, productUrl, rows, selectedOption, supplierCard, tiers, value,
  type Market, type Row } from "./market-items.ts";

const targetFields = {
  marketplace: Schema.optionalKey(Schema.Literals(MARKETS)),
  item_id: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[1-9]\d{0,29}$/))),
  url: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1500))),
};
const productSchema = Schema.Struct({
  ...targetFields,
  provider: Schema.optionalKey(Schema.Literals(["justone", "nexscope"])),
  site: Schema.optionalKey(Schema.Literals(["US", "GLO"])),
  language: Schema.optionalKey(Schema.Literals(["zh", "en", "ru", "th", "pt", "es", "tr", "vi", "ja", "ko"])),
  sku_id: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[\w.-]{1,60}$/))),
  variant_limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 30 }))),
});
const reviewSchema = Schema.Struct({
  ...targetFields,
  page: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }))),
  limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
  sort: Schema.optionalKey(Schema.Literals(["default", "latest"])),
});

type Product = typeof productSchema.Type;
interface Target { market: Market; id: string; site?: string }
function resolveTarget(a: Product): Target | string {
  if (a.url !== undefined) {
    if (a.item_id !== undefined) return "Supply either url or item_id, never both.";
    const ref = parseListing(a.url);
    if (!ref) return "Supply a full marketplace listing URL, or marketplace and numeric item_id. Use commerce_resolve for supported share links.";
    if (a.marketplace && a.marketplace !== ref.market) return "The URL and marketplace disagree.";
    if (a.site && ref.site && a.site !== ref.site) return "The AliExpress URL and site disagree.";
    return ref;
  }
  if (!a.marketplace || !a.item_id) return "Supply marketplace and item_id or one full listing URL.";
  return { market: a.marketplace, id: a.item_id, site: a.site };
}

function planProduct(t: Target, a: Product): MarketRequest | string {
  const { market, id } = t;
  if (a.site && market !== "aliexpress") return "site applies to AliExpress only.";
  if (a.language && (market !== "1688" || a.provider === "nexscope")) return "language applies to 1688 via Just One only.";
  if (a.sku_id && a.variant_limit != null) return "Use either sku_id or variant_limit.";
  if ((a.sku_id || a.variant_limit != null) && (market === "xianyu" || (market === "aliexpress" && a.provider !== "nexscope")))
    return "This route has no SKU table. Use a clean item ID without a selected option, sku_id or variant_limit for an overview only.";
  if (a.provider === "nexscope") {
    if (market === "1688") return { provider: "nexscope", path: "/alibaba1688/productDetail", params: { offerId: id } };
    if (market === "aliexpress") return { provider: "nexscope", path: "/aliexpress/productDetail", params: { url: productUrl(market, id, t.site ?? "US") } };
    return "Nexscope product details cover AliExpress and 1688 only.";
  }
  const provider = "justone";
  if (isTaobao(market)) return { provider, path: "/api/taobao/get-item-detail/v2", params: { itemId: id } };
  if (market === "1688") return { provider, path: "/api/1688/get-item-detail/v2", params: { itemId: id, language: a.language ?? "zh" } };
  if (market === "aliexpress") return { provider, path: "/api/aliexpress/get-product-detail/v1", params: { itemId: id, site: t.site ?? "US" } };
  if (market === "jd") return { provider, path: "/api/jd/get-item-detail/v4", params: { itemId: id } };
  return { provider, path: "/api/xianyu/get-item-detail/v1", params: { itemId: id } };
}

function attributes(input: unknown) {
  const result: string[] = [];
  for (const r of rows(input)) {
    const name = value(r.name, r.key, r.attName, r.attributeName, r.attrName, r.propertyName);
    const v = value(r.value, r.attributeValue, r.attrValue, r.propertyValue) ?? labels(r.vals).join(", ");
    if (name && v) result.push(name + ": " + v);
    else for (const [k, val] of Object.entries(r)) {
      const s = value(val);
      if (s) result.push(k.slice(0, 80) + ": " + s);
    }
  }
  return result.slice(0, 30).map(s => s.slice(0, 200));
}

// Just One stores most variant photos on option values, separately from its
// SKU rows. Join both identifiers exactly. Never borrow a neighboring color.
function optionImages(options: unknown) {
  const images = new Map<string, string | undefined>();
  for (const group of rows(options)) {
    const prop = value(group.pid);
    if (!prop) continue;
    for (const option of rows(group.values)) {
      const id = value(option.vid);
      const photo = link(option.imageUrl);
      if (!id || !photo || !/^\d+$/.test(prop) || !/^-?\d+$/.test(id)) continue;
      const key = prop + ":" + id;
      images.set(key, images.has(key) && images.get(key) !== photo ? undefined : photo);
    }
  }
  return (input: unknown) => {
    if (typeof input !== "string") return;
    const urls = new Set(input.split(";").map(k => images.get(k.trim())).filter(Boolean));
    if (urls.size === 1) return [...urls][0];
  };
}

function packageInfo(input: unknown) {
  const data = obj(input);
  // The provider does not specify default units for SKU package measurements.
  const positive = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined;
  const fields = present({ weight: positive(data.weight), length: positive(data.length),
    width: positive(data.width), height: positive(data.height), volume: positive(data.volume) });
  return Object.keys(fields).length ? present({ ...fields, weightUnit: value(data.weight_unit),
    dimensionUnit: value(data.dimension_unit) }) : undefined;
}

function variants(input: unknown, options: unknown) {
  const photo = optionImages(options);
  return rows(input).map(r => present({
    skuId: value(r.skuid, r.skuId, r.id), specId: value(r.specid, r.specId),
    selection: value(r.props_names, r.spec, r.skuName, r.skuAttr, r.name) ??
      ([r.color, r.size].filter(Boolean).join(" ") || rows(r.skuAttributes).map(v => value(v.valueTrans, v.value)).filter(Boolean).join(" ")),
    price: value(r.sale_price, r.price, r.salePrice, obj(r.fenxiaoPriceInfo).offerPrice),
    onePiecePrice: value(r.retailPrice, obj(r.fenxiaoPriceInfo).onePiecePrice),
    referencePrice: value(r.origin_price, r.originalPrice), stock: value(r.stock, r.amountOnSale, r.availableQuantity),
    image: link(r.imageUrl ?? r.skuImageUrl) ?? photo(r.props_ids), package: packageInfo(r.package_info),
  })).filter(x => x.skuId || x.selection);
}

function productDetails(t: Target, a: Product, req: MarketRequest, result: unknown) {
  const { id, market } = t;
  const meta = { marketplace: market, provider: req.provider, itemId: id };
  const heading = `${market} · ${req.provider} · ${id}`;
  if (result === null) return outcome("empty", heading + "\nProvider returned null. Availability cannot be established.", meta);
  const envelope = obj(result);
  const body = req.provider === "nexscope" ? asRecord(envelope.data) ?? asRecord(envelope.product) ?? envelope : envelope;
  const jd = market === "jd", fish = market === "xianyu";
  const item = jd ? obj(body.itemOnly) : fish ? obj(body.itemDO) : body;
  const observed = idOf(item.item_id ?? item.product_id ?? item.itemId ?? item.offerId ?? item.productId ?? item.id ?? item.skuId);
  if (observed && observed !== id) return failed(heading + " returned a different product ID. Do not merge these listings.");
  const title = value(item.title, item.subject, item.skuName, item.productTitle, item.name, item.desc);
  if (!title) return failed(heading + " returned no identifiable product. Inspect the retained response.");
  const shop = obj(item.shop_info ?? item.seller ?? item.supplier ?? item.store ?? body.shop_infos);
  const returnedLink = link(item.product_url ?? item.productUrl ?? item.url);
  const canonical = returnedLink ? parseListing(returnedLink) : undefined;
  if (canonical && (canonical.id !== id || (canonical.market !== market && !(isTaobao(market) && isTaobao(canonical.market))))) return failed(heading + " returned a link for a different item.");
  const actual = isTaobao(market) ? (canonical?.market ?? (shop.is_tmall === true ? "tmall" : shop.is_tmall === false ? "taobao" : null)) : market;
  if (market === "tmall" && actual === "taobao") return failed("The requested Tmall item resolved to a Taobao listing.");
  const prices = obj(item.price_info ?? item.priceInfo ?? body.priceInfo);
  const offer = obj(item.saleInfo ?? item.productSaleInfo);
  const delivery = obj(item.delivery_info ?? item.shippingInfo);
  const priceLadder = tiers(obj(item.tiered_price_info).prices ?? offer.priceRanges ?? item.priceRanges);
  const skus = variants(item.skus ?? item.skuList ?? item.productSkuInfos ?? item.newColorSize ?? item.variants, item.sku_props);
  const matches = a.sku_id ? skus.filter(s => s.skuId === a.sku_id) : skus.slice(0, a.variant_limit ?? 12);
  const selected = a.sku_id && matches.length === 1 ? matches[0] : undefined;
  const shown = a.sku_id && !selected ? [] : matches;
  const images = asArray(item.main_imgs ?? item.image ?? item.imageInfos ?? item.images ?? obj(item.productImage).images)
    .map(i => value(i, obj(i).url, obj(i).imageUrl, obj(i).name))
    .map(i => link(i) ?? (jd && i?.startsWith("jfs/") ? link("https://img10.360buyimg.com/n1/" + i) : undefined))
    .filter(Boolean).slice(0, 6);
  const price = value(prices.price, prices.jdPrice, item.price, item.soldPrice, offer.price, item.salePrice);
  const currency = value(item.currency, item.currencyCode, prices.currency) ?? (market !== "aliexpress" ? "CNY" : undefined);
  const props = jd ? rows(body.products_introduction).flatMap(r => rows(r.atts)) : item.product_props ?? item.attributes ?? item.productAttribute ?? item.cpvLabels;
  const notes = [
    ...(shown.some(s => s.package) ? ["Package values are per SKU as reported. Confirm unspecified units before using them for freight."] : []),
    ...(!observed ? ["The provider did not echo a product ID."] : []),
    ...(isTaobao(market) && !actual ? ["The marketplace subtype was not confirmed."] : []),
    ...(a.sku_id && !selected ? ["Requested SKU missing or ambiguous. Do not use the listing price for this choice."] : []),
    ...(selected ? ["Use the selected variant’s price and stock. Listing-level fields can refer to another option."] : []),
    ...(!a.sku_id && shown.length < skus.length ? [`Showing ${shown.length} of ${skus.length} variants. Read the original for the remainder.`] : []),
    ...(market === "aliexpress" && req.provider === "justone" ? ["This AliExpress route is a catalog overview without dependable variant prices."] : []),
    ...(market === "1688" ? ["Wholesale tiers and one-piece prices are separate. Check pack size, minimum order, shipping and selected SKU."] : []),
  ];
  return outcome(!observed || (a.sku_id && !shown.length) || (market === "tmall" && !actual) ? "partial" : "success",
    [heading, title, productUrl(actual ?? market, id, t.site ?? "US"), ...notes].join("\n"),
    present({
      ...meta, resolvedMarketplace: actual, title, url: productUrl(actual ?? market, id, t.site ?? "US"),
      requestedSku: a.sku_id, selectedPrice: selected?.price, selectedStock: selected?.stock,
      currency, price, low: value(prices.price_min, offer.priceRangeMin, item.minPrice),
      high: value(prices.price_max, offer.priceRangeMax, item.maxPrice), referencePrice: value(prices.origin_price, item.originalPrice),
      onePiecePrice: value(offer.retailPrice, item.retailPrice), tiers: priceLadder,
      minOrder: value(item.moq, obj(item.tiered_price_info).begin_num, offer.minOrderQuantity, item.startQuantity),
      unit: value(item.offer_unit, item.unit, offer.unit), stock: value(item.stock, item.quantity, offer.amountOnSale),
      soldOut: flag(item.is_sold_out), status: value(item.itemStatusStr), sold: value(item.sale_count, item.soldCnt),
      reviewCount: value(item.comment_count), variantsReturned: skus.length, variants: shown,
      listingCreatedAtMs: market === "1688" && Number.isSafeInteger(item.created_at) ? item.created_at : undefined,
      seller: fish ? undefined : supplierCard(shop), origin: labels(delivery.area_from).join(" ") || value(delivery.location),
      postage: value(delivery.postage, delivery.delivery_fee, item.transportFee), attributes: attributes(props), images,
      description: value(item.description, item.desc),
    }));
}

function product(a: Product, ctx: ActionContext, recoverId?: string) {
  return Effect.gen(function* () {
    const ref = resolveTarget(a);
    if (typeof ref === "string") return failed(ref);
    const fromUrl = a.url ? selectedOption(new URL(a.url, "https://invalid.example").searchParams) : undefined;
    if (fromUrl === null || (fromUrl && a.sku_id && fromUrl !== a.sku_id)) {
      return failed("The URL has an ambiguous SKU or conflicts with sku_id. Confirm the exact variant.");
    }
    const selection = fromUrl ? { ...a, sku_id: fromUrl } : a;
    const plan = planProduct(ref, selection);
    if (typeof plan === "string") return failed(plan);
    const r = yield* marketRequest(plan, ctx, recoverId);
    return r.ok ? productDetails(ref, selection, plan, r.data) : marketFailure(r);
  });
}

export const marketProductAction = defineAction({
  name: "commerce_market_product",
  description: "Inspect a listing by full URL or marketplace and item_id, including reported SKUs, order minimums, price tiers and seller identifiers.",
  schema: productSchema, billing: marketBilling, slow: true,
  execute: (a, ctx) => product(a, ctx),
  reconcile: (id, a, ctx) => recoverMarket(id, ctx, (resume, remote) => product(a, resume, remote)),
});

function review(r: Row, id: string) {
  const purchase = obj(r.auction);
  const productId = idOf(purchase.aucNumId ?? r.productId);
  if (productId && productId !== id) return;
  const text = value(r.content, r.feedback, r.commentData);
  if (!text) return;
  const wording = text.replace(/[\s，。！!,.]/g, "");
  const template = /^(?:该用户未及时主动评价系统默认好评|系统默认好评|用户未作出评价系统默认好评)$/.test(wording)
    ? "automatic" : /^该用户觉得商品非常赞给出了五星好评$/.test(wording) ? "rating-only" : undefined;
  const followUps = [...new Set([obj(r.append), ...rows(r.appendList), obj(r.afterComment)]
    .map(item => value(item.content)).filter(Boolean))];
  return present({
    reviewId: value(r.rateId, r.id, r.commentId), text, template, date: value(r.date, r.feedback_date, r.commentDate),
    stars: value(r.rate_star, r.commentScore), ratingCode: value(r.rate),
    variant: value(purchase.sku, r.sku_map) ?? ([r.productColor, r.productSize].filter(Boolean).join(" ") ||
      Object.entries(obj(r.sku_map)).map(([k, v]) => k + ": " + value(v)).join(", ")),
    followUps, helpful: value(r.likeCount, r.praiseCnt),
  });
}

export const marketReviewsAction = defineAction({
  name: "commerce_market_reviews",
  description: "Read a page of buyer feedback, variant labels and follow-up reviews on Taobao, Tmall, 1688 or JD via Just One.",
  schema: reviewSchema,
  execute: (a, ctx) => Effect.gen(function* () {
    const t = resolveTarget(a);
    if (typeof t === "string") return failed(t);
    const { market, id } = t;
    const page = a.page ?? 1, sort = a.sort ?? "default";
    if (!isTaobao(market) && market !== "1688" && market !== "jd") return failed("Reviews are available on Taobao, Tmall, 1688 and JD only.");
    if (market === "jd" && sort !== "default") return failed("JD has no review sort option.");
    const params = { itemId: id, page };
    const plan: MarketRequest = market === "jd"
      ? { provider: "justone", path: "/api/jd/get-item-comments/v1", params }
      : market === "1688" ? { provider: "justone", path: "/api/1688/get-item-rating-list/v1", params: { ...params, sortType: sort } }
      : { provider: "justone", path: "/api/taobao/get-item-comment/v3", params: { ...params, orderType: sort === "latest" ? "feedbackdate" : "general" } };
    const r = yield* marketRequest(plan, ctx);
    if (!r.ok) return marketFailure(r);
    const head = `${market} · Just One API · buyer reviews for ${id} · page ${page}`;
    const meta = { marketplace: market, provider: plan.provider, itemId: id, page, sort };
    if (r.data === null) return outcome("empty", head + "\nNull response. No inference about total review count.", meta);
    const data = obj(r.data), pageInfo = obj(data.pageInfo);
    if (data.item_id != null && idOf(data.item_id) !== id) return failed("Review response is for a different listing.");
    const list = isTaobao(market) ? data.comments : market === "jd" ? data.data : data.list;
    if (!Array.isArray(list)) return failed("Just One did not return a review list.");
    const valid = rows(list).map(v => review(v, id)).filter(Boolean);
    const reviews = valid.slice(0, a.limit ?? 8), skipped = list.length - valid.length;
    const templates = reviews.filter(r => r?.template).length;
    return outcome(skipped ? (reviews.length ? "partial" : "failed") : reviews.length ? "success" : "empty",
      head + `\nShowing ${reviews.length} of ${list.length} rows. Unusable or mismatched: ${skipped}. Rating codes are not stars.` +
        (templates ? ` ${templates} displayed rows use automatic or rating-only text. Inspect follow-ups separately.` : ""),
      present({ ...meta, reviews, returned: list.length, skipped, total: value(data.total, pageInfo.comment_count),
        hasMore: flag(data.hasNextPage), pages: value(data.maxPage, pageInfo.maxPage) }));
  }),
});
