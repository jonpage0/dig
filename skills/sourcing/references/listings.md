# Listing routes

Use `method({name:"commerce"})` for commerce calls. Omit tracking or referral parameters, private URLs and location or account identifiers. Keep a public variant or item parameter when it matters. Never derive a second market's product ID through arithmetic.

| Entry | First useful read | Check before trusting it |
|---|---|---|
| Amazon | `commerce_product` by URL or ASIN | Child ASIN, variant, Buy Box seller, destination, offer and shipping. Parent ratings can span variants. |
| AliExpress | `commerce_resolve` then `commerce_market_product` or `commerce_market_search` by distinctive title | The public short link may open the store. Just One detail is an overview. A default SKU promotion can be unrelated to the chosen set. |
| eBay | Resolve `/itm/` and retain `var`. Read that public page through the Exa method. | Confirm returned item and variation, condition, auction vs fixed price, original seller, returns, shipping and whether the listing ended. An accepted offer amount may be private. |
| Shopify | `commerce_storefront` on the public product URL, optionally with `?variant=…` | Match the seller SKU, barcode and variant image. Compare the raw price to the displayed price and currency on the localized page. Vendor names are labels. The product endpoint may cap variants. |
| Taobao, Tmall, JD, 1688 or Xianyu | `commerce_market_product` by URL or market and string item ID | Follow the exact option through to its selected price, quantity, image and shop. Look for a cheaper bare component or sample mixed into the variants. |
| Alibaba.com | Use `exa_search` with `includeDomains:["alibaba.com/product-detail"]` and the model plus distinguishing specs. Read finalists with `exa_contents`. | Verify supplier entity, place of origin, model, quoted unit, sample and tier quantities, trade terms, packaging, lead time and negotiated freight. A trader can list another factory's goods. |

Dig's eBay and international Alibaba.com routes use public documents. They provide no direct inventory or personalized checkout access. Inspect extraction status, cache age and identity before citing. A search result is a discovery lead. When extraction fails, try the exact item number in an approved public search or use a supplied screenshot, model or title. Name the coverage gap. Keep outside evidence distinct from Dig receipts. If enabled and approved, Firecrawl is another explicit page reader. Never silently substitute one paid provider for another.

## Inspect a photograph or drawing

For each decisive detail pair the exact SKU and view with the source URL and receipt. Use the host's image viewer on a supplied attachment and `exa_images` on a public catalog picture. If it needs a file, the parent can fetch that exact public HTTPS image into a private temporary folder and share the absolute path with workers on the same machine. Use a direct image from the listing without login, cookies, private links, redirects or a paid service. Never open a search destination page as though it were a picture. Keep downloaded images out of the research archive and remove temporary copies after review.

Ask the recipient to inspect a distinguishing detail, such as the dimension under the spout or the shape of the rear control. A number on a drawing applies only to the model it covers. If access fails, keep the missing observation explicit. Neither image matching nor a successful file transfer establishes what the recipient could see.

## Search across catalogs

A 1688 image search covers one marketplace. For an unresolved supplier, search export listings on Alibaba.com by shape and function as well as the requested property. A sibling variant can reveal a useful identifier even if it fails the buying requirements.

When the user has opted into paid DataForSEO and the source is ready, use its Google `search_by_image` route. Read `method({name:"dataforseo"})` and `method({name:"dataforseo",file:"references/visual-search.md"})`. Use the original public catalog URL, never a private screenshot or Just One's converted reference. A technical drawing, assembly view or label may lead to different results from the product photo.

Check the full set of nested visual-match links. Group by domain and item ID and open promising pages with the Exa method. Compare the exact package, dimensions, finish and parts. Keep separate offers that reuse a model number. Return the strongest mismatch and the specific record needed to connect the candidate supplier to the retail brand.

## Verify the property that matters

Identify what would distinguish a genuine substitute from a lookalike. Read the selected SKU's specification, parts drawing, finish code, care guide or certification for the component in question. A family-wide attribute may describe another finish. Preserve conflicts until a more specific source resolves them.

| Buyer cares about | Evidence that helps | What still leaves a gap |
|---|---|---|
| A brass finish that develops a natural patina | The maker identifies solid brass **and** an uncoated or unlacquered surface for the selected finish. Care instructions describe natural aging. | A gold color, brushed texture, antique effect or solid brass body alone |
| A sprayer without a black paddle | A rear view of the selected sprayer shows a matching push button. | A front view hides the control. If the button itself must be metal, verify its material separately. |
| A solid oak tabletop that can be refinished | The construction sheet specifies solid oak through the top and describes sanding or refinishing. | An oak finish, solid wood legs or oak veneer over a composite core |

Record the requirement, exact part and evidence in ordinary report prose or a compact table. If the evidence stops at the body, leave the accessory unresolved. For example, “matching brass sprayer” supports the seller's material claim but leaves its coating and button material open. Do not assume a price difference identifies the underlying material or its cost.

## From picture to supplier

1. Use a clean, distinctive catalog photo that actually shows the selected variant. A second view of the underside, label or connector can separate common silhouettes. For a private screenshot, search the visible title and recover a public catalog photo. Do not upload the screenshot or derive a public link for it.
2. A public Alibaba CDN JPEG/PNG can go straight into `commerce_image_search` with `strict:true`. For supported public Amazon, eBay or Shopify product images, `commerce_prepare_image` sends the catalog URL to Just One. Pass its `imageReference` unchanged as `image_url` to a separate Just One search. Both can cost money. Never resolve a returned relative reference as a web link.
3. Compare the actual pictures. A strict search still returns distractors. Inspect one or two discriminating SKUs with `commerce_market_product`. Look for the same part in a second shop and the best evidence against a match. Check the search and detail seller IDs before attributing a factory flag. A changed seller breaks that attribution.
4. Use the returned member ID in `commerce_supplier` for a 1688 profile or catalog. Use `commerce_1688_gallery` with the item ID for supplier drawings and labels. These links need visual inspection. Do not infer a certification from a tiny thumbnail. Keep the exact image link and position. Verify a QR code's domain before opening a public registry.
5. For rebrands compare uncommon SKU suffixes, product handles, identical image basenames or photographs, repeated typos and spec errors. Compare seller documents with independent parts lists and technical drawings. If the clues all came from one feed, say so.
