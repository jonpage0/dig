import { parse } from "csv-parse/sync";
import { Effect, Schema } from "effect";
import { defineAction, defineSource, outcome } from "../../core/plugin.ts";
import {
  clean,
  limitField,
  elements,
  DomUtils,
  lookup,
  LookupError,
  offsetField,
  openForm,
  postForm,
  read,
  records,
  shortText,
} from "../shared/florida.ts";

const portal =
  "https://mqa-internet.doh.state.fl.us/MQASearchServices/HealthCareProviders";
const license = Schema.String.check(
  Schema.isPattern(/^[A-Za-z]{1,5}\s?\d{1,10}$/),
);
const search = defineAction({
  name: "fl_mqa_search",
  description:
    "Search the Florida Department of Health public license register by last name or complete license number. First name and city can narrow names. Includes profession and license status.",
  schema: Schema.Struct({
    lastName: Schema.optionalKey(shortText),
    firstName: Schema.optionalKey(shortText),
    city: Schema.optionalKey(shortText),
    license: Schema.optionalKey(license),
    limit: limitField,
    offset: offsetField,
  }),
  billing: "free",
  execute: (args, ctx) =>
    lookup(
      Effect.gen(function* () {
        if (!args.license && (!args.lastName || args.lastName.length < 2))
          throw new LookupError(
            "Supply a complete license number or at least two letters of a last name.",
          );
        const url = new URL(portal + "/ExportToCsvLVP");
        url.searchParams.set(
          "jsonModel",
          JSON.stringify({
            Id: 0,
            LastName: args.lastName,
            FirstName: args.firstName,
            City: args.city,
            LicenseNumber: args.license?.replace(/\s/g, "").toUpperCase(),
          }),
        );
        const res = yield* read(ctx, url.href);
        const [header, ...rows] = Schema.decodeUnknownSync(
          Schema.Array(Schema.Array(Schema.String)),
        )(parse(res.text, { trim: true, bom: true, skip_empty_lines: true }));
        if (
          !header ||
          !["License", "Name", "Profession", "License Status"].every((f) =>
            header.includes(f),
          )
        )
          throw new LookupError(
            "Florida MQA returned an unrecognized license search response.",
          );
        return records(
          "Florida DOH license search",
          url.href,
          rows.map((row) =>
            Object.fromEntries(header.map((k, i) => [k, row[i]])),
          ),
          args.limit,
          args.offset,
        );
      }),
    ),
});

const verify = defineAction({
  name: "fl_mqa_verify",
  description:
    "Verify a complete Florida license. Returns current state license information, discipline and public complaint flags, and links to the official record and practitioner profile.",
  schema: Schema.Struct({ license }),
  billing: "free",
  execute: (args, ctx) =>
    lookup(
      Effect.gen(function* () {
        const id = args.license.replace(/\s/g, "").toUpperCase();
        const session = yield* openForm(ctx, portal);
        const post = yield* postForm(ctx, portal, session, {
          "SearchDto.LicenseNumber": id,
        });
        const location = post.headers.location;
        if (!location) {
          if (
            /Search Results Total:\s*0\b/.test(post.text) ||
            /if\s*\(\s*'False'\s*===\s*'False'\s*\)\s*\{\s*\$\('#NoResultsModal'\)\.modal\('show'\)/.test(
              post.text,
            )
          )
            return outcome(
              "empty",
              `Florida DOH returned no match for ${id}. ${portal}`,
            );
          throw new LookupError(
            "Florida DOH returned no unique verification record. Use fl_mqa_search to inspect matching licenses.",
          );
        }
        const url = new URL(location, portal);
        if (
          url.origin !== new URL(portal).origin ||
          !/^\/MQASearchServices\/HealthcareProviders\/LicenseVerification$/i.test(
            url.pathname,
          )
        )
          throw new LookupError(
            "Florida DOH did not return a license verification page. Check the license with fl_mqa_search.",
          );
        const response = yield* read(ctx, url.href);
        const tags = elements(response.text);
        const fields: Record<string, string> = {};
        for (const node of tags("dt")) {
          const key = clean(DomUtils.textContent(node));
          const dd = DomUtils.nextElementSibling(node);
          if (key && dd?.name === "dd")
            fields[key] = clean(DomUtils.textContent(dd));
        }
        if (
          fields.License?.replace(/\s/g, "").toUpperCase() !== id ||
          !fields["License Status"]
        )
          throw new LookupError(
            "The verification page did not confirm the requested Florida license.",
          );
        const profile = tags("a").find((a) =>
          a.attribs.href?.includes("/Details?"),
        )?.attribs.href;
        const result = {
          name: clean(DomUtils.textContent(tags("h3")[0] ?? [])),
          ...fields,
          profile: profile ? new URL(profile, portal).href : null,
        };
        return records(
          "Florida DOH license verification",
          url.href,
          [result],
          1,
          0,
          "Discipline on File and Public Complaint are separate state fields. Review the cited state record for orders and dates.",
        );
      }),
    ),
});

const npi = defineAction({
  name: "fl_mqa_npi",
  description:
    "Cross-check a candidate against CMS NPPES by exact NPI or Florida physician surname, with optional first name and city. Returns registry identity, taxonomy, license fields and practice locations.",
  schema: Schema.Struct({
    number: Schema.optionalKey(
      Schema.String.check(Schema.isPattern(/^\d{10}$/)),
    ),
    lastName: Schema.optionalKey(shortText),
    firstName: Schema.optionalKey(shortText),
    city: Schema.optionalKey(shortText),
    limit: limitField,
    skip: Schema.optionalKey(
      Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1000 })),
    ),
  }),
  billing: "free",
  execute: (args, ctx) =>
    lookup(
      Effect.gen(function* () {
        if (!args.number && !args.lastName)
          throw new LookupError(
            "Provide a national provider identifier or physician surname.",
          );
        const url = new URL("https://npiregistry.cms.hhs.gov/api/");
        const query = new URLSearchParams({
          version: "2.1",
          limit: String(args.limit ?? 20),
          skip: String(args.skip ?? 0),
        });
        if (args.number) query.set("number", args.number);
        else {
          query.set("state", "FL");
          query.set("enumeration_type", "NPI-1");
        }
        for (const [key, value] of [
          ["last_name", args.lastName],
          ["first_name", args.firstName],
          ["city", args.city],
        ] as const)
          if (value) query.set(key, value);
        url.search = query.toString();
        const res = yield* read(ctx, url.href);
        const data = Schema.decodeUnknownSync(
          Schema.Struct({
            result_count: Schema.Int,
            results: Schema.optionalKey(
              Schema.Array(
                Schema.Struct({
                  number: Schema.String,
                  enumeration_type: Schema.String,
                  basic: Schema.Unknown,
                  taxonomies: Schema.Unknown,
                  addresses: Schema.Unknown,
                }),
              ),
            ),
          }),
        )(res.payload);
        if (data.result_count !== (data.results?.length ?? 0))
          throw new LookupError("NPPES returned inconsistent result metadata.");
        return records(
          "CMS NPPES registry matches",
          url.href,
          data.results ?? [],
          args.limit,
          0,
          `Provider page starting at skip ${args.skip ?? 0}. Match identity and state license before attributing records. NPI enumeration alone does not establish license status.`,
        );
      }),
    ),
});

export const mqaSource = defineSource({
  id: "fl-mqa",
  group: "health",
  label: "Florida practitioner records",
  description:
    "Professional licenses, public discipline flags and NPI identity",
  about:
    "Florida Medical Quality Assurance public license search and verification with national registry cross-checks.",
  providers: [
    { name: "Florida Department of Health", url: portal },
    { name: "CMS NPI Registry", url: "https://npiregistry.cms.hhs.gov/" },
  ],
  billing: "Free. Public records.",
  actions: [search, verify, npi],
});
