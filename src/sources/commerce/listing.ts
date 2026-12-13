import { Effect, Result, Schema } from "effect";
import { freeRequest } from "../../core/http.ts";
import { defineAction, failed, outcome } from "../../core/plugin.ts";
import { extractAsinFromAmazonUrl, inferAmazonDomainFromUrl } from "./helpers.ts";
import { idOf, parseListing, present, productUrl, selectedOption } from "./market-items.ts";

type Marketplace = "amazon" | "ebay" | "alibaba" | "aliexpress" | "taobao" | "tmall" | "1688" | "jd" | "xianyu";
interface ListingRef {
  marketplace: Marketplace;
  kind: "product" | "store";
  id: string;
  url: string;
  variantId?: string;
  sellerId?: string;
}

function publicLink(input: string) {
  try {
    const u = new URL(input);
    if (u.protocol === "https:" && !u.port && !u.username && !u.password) return u;
  } catch { /* Invalid input */ }
  return undefined;
}

const alias = (u: URL): Marketplace | undefined => {
  if (u.hostname === "a.aliexpress.com" && /^\/_[a-z0-9_-]{3,60}\/?$/i.test(u.pathname)) return "aliexpress";
  if ((u.hostname === "a.co" || u.hostname === "amzn.to") && /^\/(?:d\/)?[a-z0-9_-]{4,60}\/?$/i.test(u.pathname)) return "amazon";
  if (u.hostname === "ebay.us" && /^\/(?:m\/)?[a-z0-9_-]{4,60}\/?$/i.test(u.pathname)) return "ebay";
  return undefined;
};

function resolve(u: URL): ListingRef | undefined {
  const { hostname: host, pathname, searchParams: params } = u;

  const market = parseListing(u.href);
  if (market) {
    const variantId = selectedOption(params);
    if (variantId === null) return;
    return { kind: "product", marketplace: market.market, id: market.id, ...(variantId ? { variantId } : {}),
      url: productUrl(market.market, market.id, market.site) };
  }
  if (/^(?:www\.|m\.)?aliexpress\.(?:com|us)$/.test(host)) {
    const direct = pathname.match(/^\/store\/([1-9]\d{0,29})\/?$/)?.[1];
    const shops = params.getAll("shopId");
    const id = direct ?? (pathname === "/store/v3/home.html" ? idOf(shops[0]) : undefined);
    if (!id || shops.length > 1 || (shops.length && shops[0] !== id)) return;
    const sellers = params.getAll("sellerId");
    const sellerId = sellers.length === 1 ? idOf(sellers[0]) : undefined;
    return { kind: "store", marketplace: "aliexpress", id, ...(sellerId ? { sellerId } : {}),
      url: "https://www.aliexpress.com/store/" + id };
  }
  const domain = inferAmazonDomainFromUrl(u.href);
  if (domain) {
    const asin = extractAsinFromAmazonUrl(u.href);
    if (!asin) return;
    return { kind: "product", marketplace: "amazon", id: asin, url: "https://www." + domain + "/dp/" + asin };
  }
  const ebay = host.match(/^(?:www\.|m\.)?(ebay\.(?:com|co\.uk|ca|com\.au|de|fr|es|it))$/)?.[1];
  if (ebay) {
    const id = pathname.match(/^\/itm\/(?:[^/]+\/)?([1-9]\d{8,14})\/?$/)?.[1];
    const variantId = selectedOption(params, ["var"]);
    if (!id || variantId === null) return;
    return { kind: "product", marketplace: "ebay", id, ...(variantId ? { variantId } : {}),
      url: "https://www." + ebay + "/itm/" + id + (variantId ? "?var=" + variantId : "") };
  }
  if (/^(?:[a-z0-9-]+\.)?alibaba\.com$/.test(host)) {
    const m = pathname.match(/^\/product-detail\/([A-Za-z0-9-]*[_-])([1-9]\d{4,19})\.html\/?$/);
    if (m) return { kind: "product", marketplace: "alibaba", id: m[2],
      url: "https://" + host + "/product-detail/" + m[1] + m[2] + ".html" };
  }
  return undefined;
}

// Stop at the first recognized target. In particular, never follow a provider's
// Location to an arbitrary page or retain its referral and invitation parameters.
export const resolveAction = defineAction({
  name: "commerce_resolve",
  description: "Identify a public Amazon, eBay, AliExpress, Alibaba.com or Chinese marketplace URL. Only recognized short links make a free request. No paid lookup.",
  schema: Schema.Struct({ url: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2048)) }),
  billing: "free",
  execute: ({ url }, ctx) => Effect.gen(function* () {
    const input = publicLink(url);
    if (!input) return failed("Supply a public HTTPS listing link without credentials or a custom port.");
    const source = alias(input);
    let target = resolve(input);
    if (source) {
      const label = source + "/share";
      const r = yield* Effect.result(freeRequest({
        url: input.origin + input.pathname, label, method: "GET", followRedirects: false,
        signal: ctx.signal, timeoutMs: 12_000, keep: () => {},
      }));
      if (Result.isFailure(r)) return failed("Could not read this share link. Use the full product URL or a screenshot.");
      const { status, headers } = r.success;
      const redirect = [301, 302, 303, 307, 308].includes(status) && headers.location
        ? publicLink(headers.location) : undefined;
      target = redirect && resolve(redirect);
      if (target?.marketplace !== source) target = undefined;
      ctx.keep(label, status, { destination: target ?? null });
    }
    if (!target) return failed("No unambiguous listing or shop was resolved. Supply the full product link, or use title, photo and variant as search leads.");
    const store = target.kind === "store";
    const next = store ? "Store link only. Search by the pictured title and variant. Do not use the shop ID as an item ID."
      : target.marketplace === "amazon" ? "Inspect the selected child ASIN with commerce_product."
      : target.marketplace === "ebay" || target.marketplace === "alibaba" ? "Use the sourcing method's page route. Confirm the item, seller, variant and quantity."
      : "Use commerce_market_product. Check the observed variant against the requested one.";
    return outcome("success", target.marketplace + " " + target.kind + " · " + target.id + "\n" + target.url + "\n" + next,
      present({ ...target, resolvedBy: source ? "share redirect" : "URL only" }));
  }),
});
