import { Effect, Schema } from "effect";
import { defineAction, failed, outcome } from "../../core/plugin.ts";
import { present } from "./market-items.ts";

const count = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1_000_000 }));
const money = Schema.String.check(Schema.isPattern(/^(USD|CNY) (0|[1-9]\d{0,10})(\.\d{1,2})?$/))
  .annotate({ description: 'Exact order amount such as "CNY 12.50" or "USD 0". Use zero only for confirmed free, included or inapplicable charges.' });
const charge = Schema.optionalKey(money);
const costs = ["domestic_shipping", "international_shipping", "duty", "tax", "fees"] as const;
const inputs = Schema.Struct({
  pack_price: money.annotate({ description: "Price of one selected pack at the applicable tier, e.g. CNY 80. A single item is a pack of one." }),
  units_per_pack: count, minimum_packs: count, requested_units: count,
  domestic_shipping: charge, international_shipping: charge, duty: charge, tax: charge, fees: charge,
  fx: Schema.optionalKey(Schema.Struct({
    cny_per_usd: Schema.String.check(Schema.isPattern(/^(?:[1-9]\d{0,3}|0)(?:\.\d{1,10})?$/)),
    as_of: Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)),
  })),
  basis: Schema.Literals(["estimate", "quote"]),
  benchmark_usd: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^(0|[1-9]\d{0,10})(\.\d{1,2})?$/))
    .annotate({ description: "Optional comparison amount in USD, e.g. 150.00. Use the same tax basis. Never infer equivalence from price." })),
});

// Keep both sums in integer minor units. Convert CNY once at order level,
// then round to USD cents, half up. Never divide away an order minimum.
function cents(decimal: string) {
  const [whole, fraction = ""] = decimal.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function decimal(n: bigint): string {
  if (n < 0n) return "-" + decimal(-n);
  return String(n / 100n) + "." + String(n % 100n).padStart(2, "0");
}

export const landedCostAction = defineAction({
  name: "commerce_landed_cost",
  description: "Local USD/CNY order math. Use order-level charges, omitting unknowns. Includes pack size, minimums and optional benchmark headroom. Never obtains a live quote.",
  billing: "free", schema: inputs,
  execute: (a) => Effect.sync(() => {
    const packs = Math.max(a.minimum_packs, Math.ceil(a.requested_units / a.units_per_pack));
    const units = packs * a.units_per_pack;
    const sums = { USD: 0n, CNY: 0n };
    function add(amount: string, multiple = 1) {
      const [currency, price] = amount.split(" ");
      sums[currency as keyof typeof sums] += cents(price) * BigInt(multiple);
    }
    add(a.pack_price, packs);
    const missing = costs.filter(k => a[k] === undefined);
    for (const name of costs) {
      const amount = a[name];
      if (amount !== undefined) add(amount);
    }
    if (a.fx) {
      const date = new Date(a.fx.as_of + "T00:00:00.000Z");
      if (Number(a.fx.cny_per_usd) <= 0 || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== a.fx.as_of)
        return failed("Supply a positive CNY per USD exchange rate and its calendar date.");
    }
    if (sums.CNY > 0n && !a.fx) return failed("CNY costs require a dated fx.cny_per_usd rate. No rate is fetched.");
    const [whole, fraction = ""] = (a.fx?.cny_per_usd ?? "1").split(".");
    const numerator = BigInt(whole + fraction);
    const scale = 10n ** BigInt(fraction.length);
    const value = sums.USD + (sums.CNY * scale + numerator / 2n) / numerator;
    const gap = a.benchmark_usd == null ? undefined : cents(a.benchmark_usd) - value;
    const summary = [
      packs + " pack(s) · " + units + " unit(s) ordered for " + a.requested_units + " requested.",
      (missing.length ? "Entered subtotal" : "Order total") + " · USD " + decimal(value) + " · " + a.basis,
      ...(missing.length ? ["Missing " + missing.join(", ") + ". No landed total."] : []),
      ...(gap != null ? ["Benchmark minus entered costs · USD " + decimal(gap) + ". Check scope, eligibility and product fit."] : []),
    ];
    return outcome(missing.length ? "partial" : "success", summary.join("\n"), present({
      basis: a.basis, packs, units, extraUnits: units - a.requested_units, packPrice: a.pack_price,
      charges: Object.fromEntries(costs.map(k => [k, a[k] ?? null])),
      enteredUsd: decimal(sums.USD), enteredCny: decimal(sums.CNY), fx: a.fx,
      subtotalUsd: decimal(value), missing, totalUsd: missing.length ? undefined : decimal(value),
      benchmarkUsd: a.benchmark_usd, benchmarkMinusSubtotalUsd: gap == null ? undefined : decimal(gap),
    }));
  }),
});
