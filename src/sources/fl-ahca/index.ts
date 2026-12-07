import { parse } from "csv-parse/sync";
import { Effect, Schema } from "effect";
import { defineAction, defineSource } from "../../core/plugin.ts";
import {
  clean,
  limitField,
  lookup,
  LookupError,
  offsetField,
  read,
  records,
  shortText,
} from "../shared/florida.ts";

const host = "https://quality.healthfinder.fl.gov";
const physicians = host + "/Facility-Provider/Physicians?type=0";
const setting = Schema.Literals(["outpatient", "inpatient"]);
const choicesSchema = Schema.Array(
  Schema.Struct({
    fieldName: Schema.String,
    values: Schema.Array(Schema.String),
  }),
);

function options(html: string, inpatient: boolean) {
  const pattern = inpatient
    ? /Inpatient:\s*(\[.*?\])\s*,\s*Outpatient:/s
    : /Outpatient:\s*(\[.*?\])\s*,\s*Emergency:/s;
  const json = pattern.exec(html)?.[1];
  if (!json)
    throw new LookupError("AHCA did not return the report's filter choices.");
  return Schema.decodeUnknownSync(choicesSchema)(JSON.parse(json));
}
const queryUrl = (inpatient: boolean) =>
  host + "/QueryTool/QTResults?T=" + (inpatient ? "I" : "O");
const fields = {
  year: "Year",
  county: "Facility County",
  payer: "Principal Payer",
  age: "Age Group",
  procedure: "CPT Code 1",
};
function fieldName(key: keyof typeof fields, inpatient: boolean) {
  if (inpatient && key === "county") return "Hospital County";
  if (inpatient && key === "procedure") return "MS DRG Description";
  return fields[key];
}

const choices = defineAction({
  name: "fl_ahca_choices",
  description:
    "List current Florida report years, counties, age bands, payers, outpatient primary CPT codes or inpatient MS-DRG descriptions. Filter choices by text.",
  billing: "free",
  schema: Schema.Struct({
    setting,
    field: Schema.Literals(["year", "county", "payer", "age", "procedure"]),
    match: Schema.optionalKey(shortText),
    limit: limitField,
    offset: offsetField,
  }),
  execute: (args, ctx) =>
    lookup(
      Effect.gen(function* () {
        const inpatient = args.setting === "inpatient";
        const url = queryUrl(inpatient);
        const res = yield* read(ctx, url);
        const field = options(res.text, inpatient).find(
          (f) => f.fieldName === fieldName(args.field, inpatient),
        );
        if (!field) throw new LookupError("AHCA omitted the requested filter.");
        return records(
          field.fieldName,
          url,
          field.values.filter(
            (v) =>
              v.trim() &&
              v.toLowerCase().includes(args.match?.toLowerCase() ?? ""),
          ),
          args.limit,
          args.offset,
        );
      }),
    ),
});

const facilities = defineAction({
  name: "fl_ahca_facilities",
  description:
    "Query Florida facility-level outpatient visits by primary CPT code or inpatient discharges by exact MS-DRG description, for a year. Optional county, payer and age filters use AHCA's labels.",
  billing: "free",
  schema: Schema.Struct({
    setting,
    year: Schema.Int,
    procedure: shortText,
    county: Schema.optionalKey(shortText),
    payer: Schema.optionalKey(shortText),
    age: Schema.optionalKey(shortText),
    limit: limitField,
    offset: offsetField,
  }),
  execute: (args, ctx) =>
    lookup(
      Effect.gen(function* () {
        const inpatient = args.setting === "inpatient";
        const catalog = yield* read(ctx, queryUrl(inpatient));
        const available = options(catalog.text, inpatient);
        const filters = [];
        for (const key of [
          "year",
          "procedure",
          "county",
          "age",
          "payer",
        ] as const) {
          if (args[key] === undefined) continue;
          const field = fieldName(key, inpatient);
          const value = available
            .find((f) => f.fieldName === field)
            ?.values.find(
              (v) =>
                clean(v).toLowerCase() ===
                String(args[key]).trim().toLowerCase(),
            );
          if (!value)
            throw new LookupError(
              `Unknown AHCA ${field}: ${args[key]}. Check fl_ahca_choices.`,
            );
          filters.push({ field, values: [value] });
        }
        const group = inpatient ? "Hospital Name" : "Facility Name";
        const url = new URL(
          "https://download.floridahealthfinder.gov/Handler.ashx",
        );
        url.search = new URLSearchParams({
          src: inpatient ? "Inpatient" : "Outpatient",
          agg: group,
          json: JSON.stringify(filters),
        }).toString();
        const csv = yield* read(ctx, url.href);
        const [headers, ...rows] = Schema.decodeUnknownSync(
          Schema.Array(Schema.Array(Schema.String)),
        )(parse(csv.text, { bom: true, skip_empty_lines: true }));
        if (!headers?.includes(group) || !headers.includes("File Number"))
          throw new LookupError(
            "AHCA returned an unrecognized facility report.",
          );
        const totals = rows.find((r) => r.includes("Total"));
        const items = rows
          .filter((r) => r !== totals && r[headers.indexOf(group)])
          .map((row) =>
            Object.fromEntries(headers.map((key, index) => [key, row[index]])),
          );
        return records(
          `Florida ${args.setting} facilities, ${args.year}, ${args.procedure}`,
          url.href,
          items,
          args.limit,
          args.offset,
          "Counts are facility encounters. Charges are billed charges. An omitted facility has no published row for this query." +
            (totals
              ? "\nPublisher total: " +
                JSON.stringify(
                  Object.fromEntries(headers.map((key, i) => [key, totals[i]])),
                )
              : ""),
        );
      }),
    ),
});

const countSchema = Schema.Struct({
  Name: Schema.String,
  LicNo: Schema.String,
  LicID: Schema.String,
  ProfessionNum: Schema.String,
  hip: Schema.String,
  knee: Schema.String,
  ptca: Schema.String,
  cabg: Schema.String,
  spinalfusions: Schema.String,
});
const physicianVolumes = defineAction({
  name: "fl_ahca_physicians",
  description:
    "Find a named Florida physician or compare published inpatient procedure counts for hip/knee replacement, coronary intervention/bypass, or spinal fusion. Includes report dates and Florida license.",
  billing: "free",
  schema: Schema.Struct({
    match: Schema.optionalKey(shortText),
    procedure: Schema.optionalKey(
      Schema.Literals(["hip", "knee", "ptca", "cabg", "spinalfusions"]),
    ),
    limit: limitField,
    offset: offsetField,
  }),
  execute: (args, ctx) =>
    lookup(
      Effect.gen(function* () {
        if (!args.match && !args.procedure)
          throw new LookupError(
            "Supply a physician name, license number or procedure.",
          );
        const res = yield* read(ctx, physicians);
        const json = /const data\s*=\s*(\[\[.*?\]\]);/s.exec(res.text)?.[1];
        const exclusion = /const arrToDelete\s*=\s*\[([^\]]*)\]/.exec(
          res.text,
        )?.[1];
        const dateJson = /let configDatesJson\s*=\s*("(?:\\.|[^"\\])*")/.exec(
          res.text,
        )?.[1];
        if (!json || exclusion === undefined || !dateJson)
          throw new LookupError(
            "AHCA physician table or reporting metadata changed.",
          );
        const dates = Schema.decodeUnknownSync(
          Schema.Struct({
            INPATIENT_ICD9_TIME_BEGIN: Schema.String,
            INPATIENT_ICD9_TIME_END: Schema.String,
          }),
        )(JSON.parse(JSON.parse(dateJson)));
        const [table] = Schema.decodeUnknownSync(
          Schema.Tuple([Schema.Array(countSchema)]),
        )(JSON.parse(json));
        const excluded = new Set(
          Array.from(exclusion.matchAll(/['"]([^'"]+)['"]/g), (m) => m[1]),
        );
        const count = (v: string) => (/^\d+$/.test(v) ? Number(v) : null);
        const match = args.match?.toLowerCase().split(/\s+/) ?? [];
        const rows = table.filter(
          (r) =>
            r.LicNo.trim() &&
            !excluded.has(r.LicNo) &&
            !/statewide results/i.test(r.Name) &&
            match.every((word) =>
              (r.Name + " " + r.LicNo).toLowerCase().includes(word),
            ) &&
            (!args.procedure || count(r[args.procedure]) !== null),
        );
        const proc = args.procedure;
        if (proc) rows.sort((a, b) => Number(b[proc]) - Number(a[proc]));
        return records(
          "Florida inpatient physician procedure volumes",
          physicians,
          rows.map((r) => ({
            name: clean(r.Name),
            license: r.LicNo,
            licInd: r.LicID,
            profession: r.ProfessionNum,
            hip: count(r.hip),
            knee: count(r.knee),
            coronaryIntervention: count(r.ptca),
            coronaryBypass: count(r.cabg),
            spinalFusion: count(r.spinalfusions),
          })),
          args.limit,
          args.offset,
          `Published period: ${dates.INPATIENT_ICD9_TIME_BEGIN} through ${dates.INPATIENT_ICD9_TIME_END}. Counts describe principal inpatient procedures. Null indicates unavailable or suppressed. See ${host}/compare-care/disclaimer`,
        );
      }),
    ),
});

export const ahcaSource = defineSource({
  id: "fl-ahca",
  group: "health",
  label: "Florida Health Finder",
  description: "Florida procedure volumes by facility and physician",
  about:
    "Florida Agency for Health Care Administration public hospital and outpatient reports.",
  providers: [{ name: "Florida AHCA", url: host }],
  billing: "Free. Public reports.",
  actions: [choices, facilities, physicianVolumes],
});
