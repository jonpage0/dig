# Cost and purchase friction

Use one destination, quantity, configuration and comparison date. Keep native currency, capture time, source link, seller, price basis, conditional offers and quote expiry. Use the shopper's stated payment access privately. A working payment method does not establish shipping eligibility.

## Price the route

Compare like-for-like offers that meet the requirements. If a cheaper option changes a required property or lacks evidence for it, label the difference before quoting that price. Exclude it from any claim of savings on an equivalent product.

- Start at the price for the **selected** SKU at the quantity actually ordered. Check pack size, minimum quantity, order increments and whether a displayed sample or bulk price applies. An offer of 20 units minimum means paying for all 20 even when the buyer needs one.
- Add domestic freight, forwarding or consolidation, international shipping, insurance, duty, import processing, sales tax, payment charges and currency spread once. Note which legs are included in a carrier or delivered-duty-paid quote. Do not stack welcome offers, conditional coupons or rebates. Treat an advertised shipping subsidy as conditional until eligibility is known.
- For forwarding, obtain packed dimensions and weight for the variant and confirm units. Zero dimensions can be missing data. Apply the carrier's volumetric divisor, rounding, minimums, restrictions and surcharges. Compare a direct marketplace route against forwarding. `commerce_1688_shipping` estimates the Chinese leg for an item and province only. A default destination, null total or unclear units cannot establish even that cost.
- Verify current import treatment against an authoritative source when material. Never assume a low-value shipment is exempt or apply a generic tariff percentage. Where a quote is absent, use a break-even comparison or clearly labeled scenarios.
- Distinguish delivery from purchase friction. Check stock, arrival window, return destination and payer, dispute protection, warranty, service parts, regional connectors and certifications. The practical choice can be a different product. State the sacrifice.

Compare both sides on the same basis. If one includes freight and the other is only a retail price, describe the price gap and what remains unknown. Do not label it a delivered saving.

## Local calculation

Call `commerce_landed_cost` once per meaningful scenario. Amounts use USD or CNY and decimal strings. The five charges are for the **whole order**. Omit unknown charges. Enter zero only for an evidenced inclusion, inapplicable leg or confirmed free charge. Combine applicable handling, insurance and conversion fees under `fees` and itemize them in the report. Use the same tax basis for the benchmark.

Example with fictional numbers, a known single-pack offer, an illustrative FX rate and unresolved onward costs:

```json
{
  "basis": "estimate",
  "requested_units": 1, "minimum_packs": 1, "units_per_pack": 1,
  "pack_price": "CNY 350.00", "domestic_shipping": "CNY 14",
  "fx": {"cny_per_usd":"7.0","as_of":"2026-01-15"},
  "benchmark_usd": "120.00"
}
```

The entered subtotal is $52.00. At $68.00 of additional costs the offer ties the benchmark. No delivered price is established. A negative difference means the entered costs already exceed that benchmark. Report the actual FX source and date. A reference rate is an estimate. Use `basis:"quote"` only for a current offer with real applicable charges. The calculator does not establish that the product matches or ships. For other currencies, unsupported quantity rules or an uncertain minimum, preserve the source terms and show the arithmetic or unresolved condition separately.
