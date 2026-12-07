import { readSbc } from "./document.ts";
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

const irfs = "https://irfssearch.floir.gov/";
const logNumber = Schema.String.check(Schema.isPattern(/^\d{2}-\d{5,7}$/));
const year = Schema.Int.check(
  Schema.isBetween({ minimum: 2001, maximum: 2100 }),
);
const jsonRow = Schema.Record(Schema.String, Schema.Unknown);

const search = defineAction({
  name: "fl_insurance_search",
  description:
    "Search Florida OIR Life and Health filings by file log number, or issuer/form/marketing name with filed or effective year. Returns official filing identifiers, status and dates.",
  schema: Schema.Struct({
    company: Schema.optionalKey(shortText),
    form: Schema.optionalKey(shortText),
    marketingName: Schema.optionalKey(shortText),
    logNumber: Schema.optionalKey(logNumber),
    filedYear: Schema.optionalKey(year),
    effectiveYear: Schema.optionalKey(year),
    limit: limitField,
    offset: offsetField,
  }),
  billing: "free",
  execute: (args, ctx) =>
    lookup(
      Effect.gen(function* () {
        if (
          !args.logNumber &&
          (!(args.company || args.form || args.marketingName) ||
            !(args.filedYear || args.effectiveYear))
        )
          throw new LookupError(
            "Supply a file log number, or an issuer/form/marketing name and filedYear or effectiveYear.",
          );
        const criteria: Record<string, string | number | boolean> = {
          area: 2,
          coNmSh: true,
          coNmSt: "4",
          fileLogNumSh: true,
          fileLogNumSt: "2",
          fileTypeSh: true,
          fileDtSh: true,
          closeDtSh: true,
          selFinActSh: true,
          effDtNewSh: true,
          formNumSh: true,
          formNumSt: "4",
          mktNmSh: true,
          mktNmSt: "4",
        };
        if (args.logNumber) criteria.fileLogNum = args.logNumber;
        if (args.company) criteria.coNm = args.company;
        if (args.form) criteria.formNum = args.form;
        if (args.marketingName) criteria.mktNm = args.marketingName;
        for (const [key, value] of [
          ["fileDt", args.filedYear],
          ["effDtNew", args.effectiveYear],
        ] as const) {
          if (value) {
            criteria[key + "From"] = "01/01/" + value;
            criteria[key + "To"] = "12/31/" + value;
          }
        }
        const session = yield* openForm(ctx, irfs);
        const res = yield* postForm(
          ctx,
          irfs + "Search/AdvancedSearch",
          session,
          { criteria: JSON.stringify(criteria) },
        );
        const { Data } = Schema.decodeUnknownSync(
          Schema.Struct({ Data: Schema.Array(jsonRow) }),
        )(res.payload);
        const rows = Data.filter(
          (row) => !args.logNumber || row.FileLogNumber === args.logNumber,
        ).map((row) => ({
          logNumber: row.FileLogNumber,
          filingId: row.FilingId,
          appSource: row.AppSrc,
          company: row.CoNm,
          form: row.FormNum,
          marketingName: row.MktNm,
          filingType: row.FilingType,
          filed: row.FileDt,
          closed: row.CloseDt,
          effectiveNew: row.EffDtNew,
          finalAction: row.FinalAction,
          restricted: row.IsRestricted,
        }));
        return records(
          "Florida OIR Life and Health filings",
          irfs,
          rows,
          args.limit,
          args.offset,
          "Search criteria: " +
            JSON.stringify(args) +
            ". Distinct forms may share a filing.",
        );
      }),
    ),
});

const filing = defineAction({
  name: "fl_insurance_filing",
  description:
    "Read one public IRFS filing and its plan forms and document index. Use the three identifiers returned by fl_insurance_search. Includes filing status and document access restrictions.",
  schema: Schema.Struct({
    logNumber,
    filingId: Schema.Int.check(Schema.isGreaterThan(0)),
    appSource: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  billing: "free",
  execute: (args, ctx) =>
    lookup(
      Effect.gen(function* () {
        const session = yield* openForm(ctx, irfs);
        const ids = { fn: args.logNumber, src: String(args.appSource) };
        const res = yield* postForm(ctx, irfs + "Search/GetFiling", session, {
          ...ids,
          id: String(args.filingId),
        });
        const data = Schema.decodeUnknownSync(jsonRow)(res.payload);
        if (
          data.FileLogNumber !== args.logNumber ||
          data.FilingId !== args.filingId ||
          data.AppSrc !== args.appSource
        )
          throw new LookupError("IRFS did not confirm all filing identifiers.");
        const summary = {
          logNumber: data.FileLogNumber,
          filingId: data.FilingId,
          appSource: data.AppSrc,
          type: data.FilingType,
          product: data.ProdNm,
          filed: data.FileDt,
          effectiveNew: data.EffDtNew,
          closed: data.CloseDt,
          finalAction: data.FinalAction,
          companies: data.Companies,
          forms: data.Forms,
        };
        const docs = yield* postForm(
          ctx,
          irfs + "Search/GetDocuments",
          session,
          { ...ids, fid: String(args.filingId) },
        );
        const index = Schema.decodeUnknownSync(
          Schema.Struct({
            IsRestricted: Schema.Boolean,
            Documents: Schema.NullOr(Schema.Array(jsonRow)),
          }),
        )(docs.payload);
        const documents = index.IsRestricted
          ? []
          : (index.Documents ?? [])
              .filter((doc) => doc.IsTradeSecret !== true)
              .map((doc) => ({
                title: doc.DocumentTitle,
                form: doc.FormNumber,
                type: doc.DocumentType,
                date: doc.DocumentDate,
                pages: doc.Pages,
                stamped: doc.IsStamped,
              }));
        return outcome(
          "success",
          [
            "Florida OIR filing " + args.logNumber,
            irfs,
            JSON.stringify(summary),
            JSON.stringify({ restricted: index.IsRestricted, documents }),
            "Documents are indexed by the state. For filing copies use the public IRFS document-request form; an index entry alone does not establish plan benefits.",
          ].join("\n"),
        );
      }),
    ),
});

const sbc = defineAction({
  name: "fl_insurance_sbc",
  description:
    "Find issuer-published Florida Blue individual/family under-65 Summary of Benefits and Coverage documents by plan number. Returns links, plan variants and effective periods.",
  schema: Schema.Struct({
    plan: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9-]{1,15}$/)),
    year: Schema.optionalKey(year),
  }),
  billing: "free",
  execute: (args, ctx) =>
    lookup(
      Effect.gen(function* () {
        const plan = args.plan.toUpperCase();
        const id = Buffer.from("order=desc&lang=en&plan_id=" + plan)
          .toString("base64")
          .replace(/=+$/, "");
        const url =
          "https://www.floridablue.com/sbc/search/byplan/search-results?id=" +
          encodeURIComponent(id);
        const res = yield* read(ctx, url);
        const tags = elements(res.text);
        const links = tags("a").filter((node) =>
          node.attribs.href?.includes("/fileviewer?"),
        );
        if (
          tags("form").some((node) => node.attribs.id === "sbc-plan") &&
          !links.length
        )
          return outcome(
            "empty",
            `Florida Blue returned its plan-search form without SBC results for ${plan}. ${url}`,
          );
        const labels = tags("p").map((el) => clean(DomUtils.textContent(el)));
        if (!labels.some((line) => line.endsWith("Plan Number: " + plan)))
          throw new LookupError(
            "Florida Blue did not confirm the requested plan number.",
          );
        const docs = links.map((el) => {
          const text = clean(DomUtils.textContent(el));
          const dates =
            /effective\s+(\d\d\/\d\d\/(\d{4}))\s+to\s+(\d\d\/\d\d\/(\d{4}))/i.exec(
              text,
            );
          if (!dates)
            throw new LookupError(
              "The issuer changed its benefit document period format.",
            );
          return {
            title: text,
            from: dates[1],
            to: dates[3],
            startYear: Number(dates[2]),
            endYear: Number(dates[4]),
            url: new URL(el.attribs.href, url).href,
          };
        });
        return records(
          "Florida Blue Summary of Benefits and Coverage",
          url,
          docs.filter(
            (d) =>
              !args.year ||
              (d.startYear <= args.year && d.endYear >= args.year),
          ),
          100,
        );
      }),
    ),
});

export const insuranceSource = defineSource({
  id: "fl-insurance",
  group: "health",
  label: "Florida health insurance",
  description: "Florida OIR filings, plan forms and issuer SBC documents",
  about:
    "Search official Florida Life and Health rate/form filings and Florida Blue individual-market benefit documents.",
  providers: [
    { name: "Florida OIR", url: irfs },
    {
      name: "Florida Blue",
      url: "https://www.floridablue.com/sbc/search/byplan",
    },
  ],
  billing: "Free. Public lookups.",
  actions: [search, filing, sbc, readSbc],
});
