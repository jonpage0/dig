import { Effect, Schema } from "effect";
import { defineAction, failed, outcome } from "../../core/plugin.ts";
import { asArray } from "./helpers.ts";
import { marketFailure, marketRequest } from "./market-client.ts";
import { idOf, link, obj, present, value } from "./market-items.ts";

const itemId = Schema.String.check(Schema.isPattern(/^[1-9]\d{0,29}$/));

export const galleryAction = defineAction({
  name: "commerce_1688_gallery",
  description: "Get a 1688 supplier's description image links to inspect drawings, dimensions and labels via Just One. Does not load the images.",
  schema: Schema.Struct({
    item_id: itemId,
    limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 40 }))),
  }),
  execute: ({ item_id, limit }, ctx) => Effect.gen(function* () {
    const r = yield* marketRequest({ provider: "justone", path: "/api/1688/get-item-description-images/v1",
      params: { itemId: item_id } }, ctx);
    if (!r.ok) return marketFailure(r);
    if (r.data === null) return outcome("empty", "No description data returned. Drawing availability is unknown.");
    const data = obj(r.data);
    if (idOf(data.item_id) !== item_id) return failed("The supplier gallery did not confirm the requested item ID.");
    if (!Array.isArray(data.detail_imgs)) return failed("No usable description image list. Check the original.");
    const originals = asArray(data.detail_imgs);
    const images = originals.flatMap((photo, i) => {
      const url = link(photo);
      if (!url || !/^https:\/\/[a-z0-9.-]+\.alicdn\.com\//i.test(url)) return [];
      return [{ position: i + 1, url }];
    });
    const omitted = originals.length - images.length;
    const shown = images.slice(0, limit ?? 20);
    return outcome(omitted ? "partial" : images.length ? "success" : "empty",
      "1688 · " + item_id + " · " + shown.length + " of " + originals.length + " description images. " +
      "Read the relevant images before citing a measurement. Gallery images can cover several variants.",
      { itemId: item_id, provider: "justone", images: shown, omitted, returned: originals.length });
  }),
});

export const shippingAction = defineAction({
  name: "commerce_1688_shipping",
  description: "Estimate domestic freight for one 1688 listing to a Chinese province through Just One. Excludes onward shipping, import and handling costs.",
  schema: Schema.Struct({
    item_id: itemId,
    province: Schema.String.check(Schema.isPattern(/^(?:\p{Script=Han}{2,12}|[a-zA-Z]{2,3})$/u))
      .annotate({ description: "Chinese province name or abbreviation, e.g. 广东 or gd. Never supply an address." }),
    quantity: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1_000_000 }))),
    total_weight_kg: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(1_000_000)))
      .annotate({ description: "Verified packed weight for the whole order in kg. Omit if unknown." }),
  }),
  execute: ({ item_id, province, quantity = 1, total_weight_kg }, ctx) => Effect.gen(function* () {
    const r = yield* marketRequest({ provider: "justone", path: "/api/1688/get-item-shipping/v1",
      params: { itemId: item_id, province, totalQuantity: quantity, totalWeight: total_weight_kg } }, ctx);
    if (!r.ok) return marketFailure(r);
    const data = obj(r.data);
    if (data.item_id != null && idOf(data.item_id) !== item_id) return failed("Shipping response is for a different item.");
    const destination = value(data.shipping_to);
    const amount = data.total_fee;
    const warnings = [];
    const matches = /^[a-z]+$/i.test(province) ? destination?.toLowerCase() === province.toLowerCase()
      : destination?.split(/[,，、\s]+/).some(p => p === province || p === province + "省" || p === province + "市");
    if (!matches) warnings.push("The response did not confirm the requested province.");
    if (data.total_quantity == null) warnings.push("No returned quantity.");
    if (data.total_quantity != null && Number(data.total_quantity) !== quantity) warnings.push("Returned quantity differs.");
    if (total_weight_kg != null && (data.total_weight == null || Number(data.total_weight) !== total_weight_kg)) warnings.push("Returned weight differs.");
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) warnings.push("No usable total fee returned.");
    return outcome(warnings.length ? "partial" : "success",
      ["1688 · domestic freight only · " + item_id, ...warnings,
        "Check the returned destination, units, variant weight and fees before use. No international shipping or taxes are established."].join("\n"),
      present({ provider: "justone", itemId: item_id, requestedProvince: province, requestedQuantity: quantity,
        requestedWeightKg: total_weight_kg, destination, unit: value(data.unit), quantity: value(data.total_quantity),
        weightKg: value(data.total_weight), firstUnit: value(data.first_unit), firstFee: value(data.first_unit_fee),
        nextUnit: value(data.next_unit), nextFee: value(data.next_unit_fee), currency: value(data.currency),
        reportedFee: value(amount), totalFee: warnings.length ? undefined : value(amount), scope: "China domestic" }));
  }),
});
