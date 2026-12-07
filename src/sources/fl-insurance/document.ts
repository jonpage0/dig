import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { Effect, Schema } from "effect";
import { freeBytes } from "../../core/http.ts";
import { defineAction, outcome } from "../../core/plugin.ts";
import { findExecutable } from "../shared/executables.ts";
import { elements, lookup, LookupError } from "../shared/florida.ts";

export const readSbc = defineAction({
  name: "fl_insurance_sbc_read",
  description:
    "Read one page of a Florida Blue benefit PDF using its official fileviewer URL from fl_insurance_sbc. Retains the PDF and reports its digest. Text extraction requires pdftotext (Poppler).",
  schema: Schema.Struct({
    url: Schema.String.check(Schema.isMaxLength(2000)),
    page: Schema.optionalKey(
      Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 })),
    ),
  }),
  billing: "free",
  execute: (args, ctx) =>
    lookup(
      Effect.gen(function* () {
        const url = URL.parse(args.url);
        if (
          url?.origin !== "https://www.floridablue.com" ||
          url.pathname !== "/fileviewer" ||
          url.username ||
          url.password ||
          url.searchParams.size !== 1 ||
          !url.searchParams.get("id")
        )
          throw new LookupError(
            "Use the Florida Blue fileviewer URL returned by fl_insurance_sbc.",
          );
        const response = yield* freeBytes(url.href, {
          signal: ctx.signal,
          timeoutMs: 25000,
          followRedirects: false,
          maxBytes: 12 * 1024 * 1024,
        });
        if (response.status !== 200 || response.exceededMaxBytes) {
          ctx.keep(url.href, response.status, {
            exceededMaxBytes: response.exceededMaxBytes ?? false,
          });
          throw new LookupError(
            `Could not read the benefit document (HTTP ${response.status}, 12 MiB limit).`,
          );
        }
        const bytes = Buffer.from(response.bytes);
        const prefix = "data:application/pdf;base64,";
        const src =
          bytes.subarray(0, 5).toString() === "%PDF-"
            ? null
            : elements(bytes.toString("utf8"))("iframe").find(
                (el) => el.attribs.id === "pdfView",
              )?.attribs.src;
        if (src !== null && !src?.startsWith(prefix))
          throw new LookupError(
            "The issuer viewer did not return a benefit PDF.",
          );
        const pdf = src
          ? Buffer.from(src.slice(prefix.length), "base64")
          : bytes;
        if (pdf.subarray(0, 5).toString() !== "%PDF-")
          throw new LookupError("The embedded document is not a PDF.");
        const sha256 = createHash("sha256").update(pdf).digest("hex");
        ctx.keep(url.href, response.status, {
          contentType: "application/pdf",
          encoding: "base64",
          sha256,
          data: pdf.toString("base64"),
        });
        const binary = findExecutable("pdftotext");
        if (!binary)
          return outcome(
            "partial",
            `Publisher document: ${url.href}\nPDF SHA-256: ${sha256}\nInstall Poppler (pdftotext) to read individual pages.`,
          );
        const page = args.page ?? 1;
        const text = yield* Effect.tryPromise({
          try: () =>
            new Promise<string>((resolve, reject) => {
              const child = execFile(
                binary,
                [
                  "-f",
                  String(page),
                  "-l",
                  String(page),
                  "-layout",
                  "-enc",
                  "UTF-8",
                  "-",
                  "-",
                ],
                {
                  encoding: "utf8",
                  timeout: 12000,
                  maxBuffer: 1024 * 1024,
                  signal: ctx.signal,
                },
                (error, stdout) =>
                  error ? reject(error) : resolve(stdout.trim()),
              );
              child.stdin?.on("error", reject);
              child.stdin?.end(pdf);
            }),
          catch: () =>
            new LookupError(
              "Poppler could not read that PDF page. Check the page number and the original document.",
            ),
        });
        return outcome(
          text ? "success" : "partial",
          `${url.href}\nPDF SHA-256: ${sha256}\nPage ${page}\n${text || "No extractable text on this page."}`,
          { page, sha256 },
        );
      }),
    ),
});
