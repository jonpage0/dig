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
- **Image matching.** Accept only public HTTPS JPEG/PNG links from alicdn.com or aliexpress-media.com subdomains without query strings. Prefer an unmodified 1688 image. A provider may reject some external images. Just One supports strict matching. Nexscope's factory filter requests certified factories. Neither checks physical equivalence.
- **Shops.** For 1688 use the seller's `memberId` from a product, search or factory result. For Taobao and Tmall use both `sellerId` and `shopId` from product detail. A product ID differs from a shop ID. Catalog and profile have independent coverage. If one fails, report the gap. For JD, omit review sorting.
