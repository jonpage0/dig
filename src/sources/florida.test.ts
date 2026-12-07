import assert from "node:assert/strict";
import test from "node:test";
import { Effect, Layer } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import {
  FreeHttp,
  makeFreeClient,
  makePaidClient,
  PaidHttp,
} from "../core/http.ts";
import { decodeActionArgs, executeAction } from "../core/plugin.ts";
import { actionByName } from "./index.ts";

async function run(
  name: string,
  args: unknown,
  serve: (url: URL, method: string) => Response,
) {
  const action = actionByName(name)?.action;
  assert.ok(action);
  const decoded = decodeActionArgs(action, args);
  assert.ok(decoded.ok);
  const captured: unknown[] = [];
  const client = HttpClient.make((req) =>
    Effect.sync(() =>
      HttpClientResponse.fromWeb(req, serve(new URL(req.url), req.method)),
    ),
  );
  const layer = Layer.mergeAll(
    Layer.succeed(
      FreeHttp,
      makeFreeClient(client, { resolveDns: false, retries: 0 }),
    ),
    Layer.succeed(PaidHttp, makePaidClient(client, { resolveDns: false })),
  );
  const result = await Effect.runPromise(
    executeAction(action, decoded.args, {
      project: "/tmp",
      digId: "fixture",
      signal: new AbortController().signal,
      keep: (_label, _status, body) => captured.push(body),
      progress: () => {},
    }).pipe(Effect.provide(layer)),
  );
  return { result, captured };
}

test("AHCA accepts the publisher's matching labels and keeps facility totals outside the individual rows", async () => {
  const catalog =
    "Outpatient: " +
    JSON.stringify([
      { fieldName: "Year", values: ["2025"] },
      { fieldName: "CPT Code 1", values: ["12345"] },
      { fieldName: "Facility County", values: ["EXAMPLE"] },
    ]) +
    ", Emergency:";
  const { result } = await run(
    "fl_ahca_facilities",
    {
      setting: "outpatient",
      procedure: "12345",
      year: 2025,
      county: "Example",
    },
    (url) => {
      if (url.hostname.startsWith("quality.")) return new Response(catalog);
      assert.ok(url.searchParams.get("json")?.includes("EXAMPLE"));
      return new Response(
        'Profile Page,File Number,Facility Name,Visits\r\n,111,"Hospital, East",34\r\nTotal,,,34\r\n',
      );
    },
  );
  assert.equal(result.status, "success");
  assert.equal(result.details?.matches, 1);
  assert.match(result.text, /Hospital, East/);
  const bad = await run(
    "fl_ahca_facilities",
    { setting: "outpatient", procedure: "12345", year: 1999 },
    () => new Response(catalog),
  );
  assert.equal(bad.result.status, "failed");
});

test("physician report honors exclusions and distinguishes suppressed counts from zero", async () => {
  const row = {
    Name: "Example",
    LicNo: "ME1",
    LicID: "1",
    ProfessionNum: "1501",
    hip: "0",
    knee: "-1",
    ptca: "-1",
    cabg: "-1",
    spinalfusions: "-1",
  };
  const dates = JSON.stringify({
    INPATIENT_ICD9_TIME_BEGIN: "Jan 2024",
    INPATIENT_ICD9_TIME_END: "Dec 2025",
  });
  const page =
    "const data = " +
    JSON.stringify([[row, { ...row, LicNo: "ME2" }]]) +
    "; const arrToDelete = ['ME2']; let configDatesJson = " +
    JSON.stringify(dates) +
    ";";
  const { result } = await run(
    "fl_ahca_physicians",
    { match: "Example" },
    () => new Response(page),
  );
  assert.equal(result.details?.matches, 1);
  assert.match(result.text, /"hip":0,"knee":null/);
  assert.doesNotMatch(result.text, /ME2/);
});

test("MQA verifies the actual license after the form redirect and excludes session tokens from evidence", async () => {
  const fixtureToken = "test-form-nonce-1234";
  const { result, captured } = await run(
    "fl_mqa_verify",
    { license: "ME123" },
    (url, method) => {
      if (method === "POST")
        return new Response("", {
          status: 302,
          headers: {
            location:
              "/MQASearchServices/HealthcareProviders/LicenseVerification?LicInd=1&Procde=1501",
          },
        });
      if (!url.search)
        return new Response(
          '<input type="hidden" name="__RequestVerificationToken" value="' +
            fixtureToken +
            '">',
          {
            headers: {
              "set-cookie": "__RequestVerificationToken=nonceCookie; path=/",
            },
          },
        );
      return new Response(
        "<h3>Example</h3><dl><dt>License</dt><dd>ME999</dd><dt>License Status</dt><dd>Active</dd></dl>",
      );
    },
  );
  assert.equal(result.status, "failed");
  assert.match(result.text, /did not confirm/);
  assert.doesNotMatch(
    JSON.stringify(captured),
    /test-form-nonce-1234|nonceCookie/,
  );
});

test("a filing must match all identifiers and the SBC reader only accepts issuer viewer links", async () => {
  const filing = await run(
    "fl_insurance_filing",
    { logNumber: "26-123456", filingId: 42, appSource: 1 },
    (_url, method) =>
      method === "GET"
        ? new Response(
            '<input name="__RequestVerificationToken" value="example">',
            {
              headers: {
                "set-cookie": "__RequestVerificationToken=test; path=/",
              },
            },
          )
        : Response.json({
            FileLogNumber: "26-123456",
            FilingId: 41,
            AppSrc: 1,
          }),
  );
  assert.equal(filing.result.status, "failed");
  const invalid = await run(
    "fl_insurance_sbc_read",
    { url: "https://example.com/fileviewer?id=example" },
    () => {
      throw Error("unexpected request");
    },
  );
  assert.equal(invalid.result.status, "failed");
  assert.match(invalid.result.text, /Florida Blue fileviewer/);
});

test("Florida Blue returns the year-matching document even when a plan has several coverage periods", async () => {
  const page =
    '<p>Plan Number: 505</p><a href="/fileviewer?id=old">Example effective 01/01/2025 to 12/31/2025</a><a href="/fileviewer?id=new">Example effective 07/01/2026 to 06/30/2027</a>';
  const { result } = await run(
    "fl_insurance_sbc",
    { plan: "505", year: 2027 },
    () => new Response(page),
  );
  assert.equal(result.details?.matches, 1);
  assert.match(result.text, /fileviewer\?id=new/);
  assert.doesNotMatch(result.text, /fileviewer\?id=old/);
});
