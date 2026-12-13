# Marketplace lookups

Example arguments for the `commerce` tool. Each action needs the same dig handle. Replace placeholders with identifiers observed in earlier responses. Pick only the calls the question needs.

| Action | Example args |
|---|---|
| `commerce_market_search` | `{"marketplace":"aliexpress","query":"6mm aluminum rotary knob","region":"US","currency":"USD","locale":"en_US","limit":5}` |
| `commerce_market_search` | `{"marketplace":"tmall","query":"铝合金旋钮","sort":"sales","min_price":1,"max_price":60}` |
| `commerce_market_search` | `{"marketplace":"1688","query":"铝合金旋钮","provider":"nexscope","factory_only":true,"max_moq":10,"days":30,"sort":"sales"}` |
| `commerce_market_product` | `{"marketplace":"1688","item_id":"<item ID>","language":"en","variant_limit":8}` |
| `commerce_image_search` | `{"image_url":"<catalog image URL>","query":"铝合金旋钮","strict":true,"limit":5}` |
| `commerce_supplier` | `{"marketplace":"1688","kind":"factories","query":"铝合金旋钮","sort":"repurchase"}` |
| `commerce_supplier` | `{"marketplace":"1688","kind":"profile","member_id":"<member ID>"}` |
| `commerce_supplier` | `{"marketplace":"taobao","kind":"catalog","seller_id":"<seller ID>","shop_id":"<shop ID>","sort":"sales"}` |
| `commerce_market_reviews` | `{"marketplace":"tmall","item_id":"<item ID>","sort":"latest","limit":8}` |

- **Just One** is the default. Taobao and Tmall use CNY. AliExpress defaults to the US market. For another destination set region, currency and locale together. Distinguish requested currency from currency confirmed by the listing. A promotion can be for the default SKU alone. AliExpress item detail is an overview. Its `site` can be `US` or `GLO`.
- **Sort and paging.** Use `page` starting at 1. AliExpress, Taobao, Tmall and 1688 through Just One support `sales`, `price_asc`, `price_desc` and optional price bounds. Xianyu supports price ordering and `newest`. JD accepts keyword and page. The 1688 `super_factory` filter is a platform classification.
- **Nexscope** is explicit. Its AliExpress search accepts query, limit and page 1–20. Its 1688 keyword search requires Chinese and can request 7- or 30-day estimates. Product IDs must remain strings. Ask for `sku_id` instead of `variant_limit` only to isolate a specific variant. Prefer reading an already saved variant table locally.
- **Image matching.** For direct matches use public HTTPS JPEG/PNG links from alicdn.com or aliexpress-media.com subdomains without query strings. Prefer an unmodified 1688 image. A provider may reject some external images. Just One supports strict matching. Nexscope's factory filter requests certified factories. Neither checks physical equivalence.
- **Shops.** For 1688 use the seller's `memberId` from a product, search or factory result. For Taobao and Tmall use both `sellerId` and `shopId` from product detail. A product ID differs from a shop ID. Catalog and profile have independent coverage. If one fails, report the gap. For JD, omit review sorting.

## Sourcing actions

- `commerce_resolve` takes a public HTTPS `url`. A full link is parsed locally. A supported Amazon, eBay or AliExpress short link makes a free request for the first redirect. Only a recognized same-market destination is accepted. A store result requires a separate product search. Confirm the actual variation before using any quoted price.
- `commerce_storefront` takes a public Shopify product `url` with an optional numeric `?variant=` selection. Otherwise `limit` bounds the preview. It reads the public product JSON only. Store prices are raw amounts, not dollars. Check currency and the selected page. Vendor, SKU and image names are useful attribution clues.
- `commerce_prepare_image` accepts an `image_url` from a public item gallery on m.media-amazon.com, i.ebayimg.com or cdn.shopify.com. This is a paid Just One conversion. Pass its exact `imageReference` as `image_url` to a separate Just One `commerce_image_search` call. No upload, query secrets, customer images or external files. For direct Alibaba CDN photos skip conversion.
- `commerce_1688_gallery` takes a string `item_id` and optional `limit`. Inspect the returned image URLs for model-specific evidence. Compare the seller identity on the item detail and the shop before attributing any claims.
- `commerce_1688_shipping` takes `item_id`, a Chinese `province` such as `广东`, optional `quantity` and optional verified `total_weight_kg`. The amount is for Chinese domestic freight only. Check destination, rates, currency and weight. A default tariff is not a confirmed quote for the destination.
- `commerce_landed_cost` uses decimal USD and CNY amounts and an explicit dated rate for CNY. See `method({name:"sourcing",file:"references/cost.md"})` for the order inputs and break-even example. It does no retrieval.

On a product lookup the URL’s numeric `skuId`, `sku_id` or `skuIdStr` selects one SKU. A conflicting explicit `sku_id` stops the call. For AliExpress via Just One use the base item for an overview, keeping the requested option separate.

A SKU photo may be stored on its selected option instead of the SKU row. Use the exact ID match when available. The provider can omit package units. Confirm dimensions on the packaging, and never infer that a zero or missing listing-level postage field covers onward delivery.
