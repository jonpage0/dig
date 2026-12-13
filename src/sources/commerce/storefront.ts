import { Effect, Result, Schema } from "effect";
import { freeRequest } from "../../core/http.ts";
import { defineAction, failed, outcome } from "../../core/plugin.ts";
import { validatePublicUrlSyntax } from "../../core/ssrf.ts";
import { parseProviderJson } from "../shared/justone.ts";
import { asArray } from "./helpers.ts";
import { flag, idOf, link, obj, present, rows, value } from "./market-items.ts";

// A public Shopify product JSON read. Never use cart, checkout, login or
// customer endpoints. Locale is significant and the response need not name
// the presentment currency. Keep the platform's price units until corroborated.
function productTarget(input: string) {
  const u = validatePublicUrlSyntax(input);
  if (!(u instanceof URL) || u.protocol !== "https:" || u.port || u.username || u.password) return;
  const m = u.pathname.match(/^\/(?:([a-z]{2}(?:-[a-z]{2})?)\/)?(?:collections\/[a-z0-9_-]+\/)?products\/([a-z0-9_-]{1,255})(?:\.js)?\/?$/i);
  if (!m) return;
  const selection = u.searchParams.getAll("variant");
  if (selection.length > 1 || (selection.length && !/^[1-9]\d{0,29}$/.test(selection[0]))) return;
  const path = (m[1] ? "/" + m[1] : "") + "/products/" + m[2];
  return { page: u.origin + path, handle: m[2], selected: selection[0] };
}

export const storefrontAction = defineAction({
  name: "commerce_storefront",
  description: "Read a public Shopify /products/ URL. Match an optional ?variant= ID, SKUs and catalog photos. Prices are raw store units. No cart or login.",
  billing: "free",
  schema: Schema.Struct({
    url: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2048)),
    limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 30 }))),
  }),
  execute: ({ url, limit }, ctx) => Effect.gen(function* () {
    const t = productTarget(url);
    if (!t || (t.selected && limit != null)) return failed("Use a public HTTPS Shopify product page with one numeric variant, or omit variant to list options with limit.");
    const res = yield* Effect.result(freeRequest({
      url: t.page + ".js", label: "shopify/product", signal: ctx.signal, keep: ctx.keep,
      parseJson: parseProviderJson, followRedirects: false, timeoutMs: 15_000, headers: { Accept: "application/json" },
    }));
    if (Result.isFailure(res)) return failed("Public storefront product read failed.");
    const { status, payload } = res.success;
    const body = obj(payload), productId = idOf(body.id), title = value(body.title);
    if (status !== 200 || body.handle !== t.handle || !productId || !title || !Array.isArray(body.variants)) {
      return failed("No matching public Shopify product response (HTTP " + status + "). No inference about availability.");
    }
    const all = rows(body.variants).flatMap(v => {
      const id = idOf(v.id);
      if (!id) return [];
      const image = obj(v.featured_image);
      if (v.product_id != null && idOf(v.product_id) !== productId) return [];
      const matches = image.product_id == null || idOf(image.product_id) === productId;
      return [present({
        id, url: t.page + "?variant=" + id, selection: value(v.title), sku: value(v.sku), barcode: value(v.barcode),
        available: flag(v.available), priceRaw: value(v.price), compareAtRaw: value(v.compare_at_price),
        image: matches ? link(image.src ?? v.featured_image) : undefined,
      })];
    });
    const variants = t.selected ? all.filter(v => v.id === t.selected) : all.slice(0, limit ?? 12);
    const ambiguous = t.selected && variants.length !== 1;
    const warnings = [
      ...(ambiguous ? ["Selected variant missing or ambiguous. Never substitute the first offer."] : []),
      ...(all.length !== body.variants.length ? ["Some rows had missing or inconsistent identities."] : []),
      ...(body.variants.length >= 250 ? ["Shopify's response may be capped at 250 variants."] : []),
      ...(!t.selected && variants.length < all.length ? ["Read the retained original for additional variants."] : []),
      "Check the displayed currency and price on the storefront. Raw amounts are not major currency units.",
      "Matching SKUs and catalog photos can identify reused listings. They cannot prove who made the item.",
    ];
    return outcome(ambiguous || !all.length || all.length !== body.variants.length ? "partial" : "success",
      [title, t.page, ...warnings].join("\n"),
      present({ productId, title, url: t.page, vendor: value(body.vendor), selectedVariant: t.selected,
        returned: body.variants.length, variants: ambiguous ? [] : variants,
        images: asArray(body.images).map(link).filter(Boolean).slice(0, 16) }));
  }),
});
