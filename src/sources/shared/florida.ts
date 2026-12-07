import { DomUtils, parseDocument } from "htmlparser2";
import { Cause, Effect, Schema } from "effect";
import {
  freeRequest,
  type FreeHttp,
  type KeptRequestOptions,
} from "../../core/http.ts";
import type { ActionContext, ActionOutcome } from "../../core/plugin.ts";
import { failed, outcome } from "../../core/plugin.ts";

export { DomUtils };
export function elements(html: string) {
  const document = parseDocument(html);
  return (tag: string) =>
    DomUtils.findAll((node) => node.name === tag, document.children);
}
export const shortText = Schema.Trimmed.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(160),
);
export const limitField = Schema.optionalKey(
  Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
);
export const offsetField = Schema.optionalKey(
  Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100000 })),
);
export const clean = (text: string) => text.replace(/\s+/g, " ").trim();

export class LookupError extends Error {}

export function lookup(work: Effect.Effect<ActionOutcome, Error, FreeHttp>) {
  return work.pipe(
    Effect.catchCause((cause) => {
      const error = Cause.squash(cause);
      return Effect.succeed(
        failed(
          error instanceof LookupError
            ? error.message
            : "The public record could not be decoded. Check the publisher's page.",
        ),
      );
    }),
  );
}

export function records(
  title: string,
  url: string,
  rows: readonly unknown[],
  limit = 20,
  offset = 0,
  note = "",
) {
  const page = rows.slice(offset, offset + limit);
  return outcome(
    rows.length ? "success" : "empty",
    [
      title,
      url,
      note,
      `Matches: ${rows.length}. Returned: ${page.length}. Offset: ${offset}.`,
      ...page.map((row) => JSON.stringify(row)),
    ]
      .filter(Boolean)
      .join("\n"),
    {
      url,
      matches: rows.length,
      offset,
      nextOffset: offset + limit < rows.length ? offset + limit : null,
    },
  );
}

// Session cookies and hidden form tokens are transport details, never receipt evidence.
function stripFormSecrets(html: string) {
  return html.replace(/<input\b[^>]*>/gi, (tag) =>
    /__RequestVerificationToken/i.test(tag) ? "" : tag,
  );
}

type ReadOptions = Pick<
  KeptRequestOptions,
  "method" | "headers" | "rawBody" | "followRedirects"
>;
export function read(ctx: ActionContext, url: string, opts: ReadOptions = {}) {
  return freeRequest({
    url,
    ...opts,
    label: url,
    signal: ctx.signal,
    timeoutMs: 25000,
    keep: (label, status, body) =>
      ctx.keep(
        label,
        status,
        typeof body === "string" ? stripFormSecrets(body) : body,
      ),
  }).pipe(
    Effect.mapError(
      () => new LookupError(`Could not reach ${new URL(url).host}.`),
    ),
    Effect.map((response) => {
      if (
        response.status < 200 ||
        response.status >= (opts.followRedirects === false ? 400 : 300)
      )
        throw new LookupError(
          `Publisher returned HTTP ${response.status} for ${new URL(url).pathname}.`,
        );
      return response;
    }),
  );
}

export function openForm(ctx: ActionContext, url: string) {
  return read(ctx, url, { followRedirects: false }).pipe(
    Effect.map((response) => {
      const token = elements(response.text)("input").find(
        (el) => el.attribs.name === "__RequestVerificationToken",
      )?.attribs.value;
      const cookie = (response.headers["set-cookie"] ?? "")
        .split(/,\s*(?=[^\s;,=]+=)/)
        .map((item) => item.split(";")[0]?.trim())
        .filter(Boolean)
        .join("; ");
      if (!token || !cookie)
        throw new LookupError(
          "The publisher's public search form did not provide its session fields.",
        );
      return { token, cookie };
    }),
  );
}

export function postForm(
  ctx: ActionContext,
  url: string,
  session: { token: string; cookie: string },
  fields: Record<string, string>,
) {
  return read(ctx, url, {
    method: "POST",
    followRedirects: false,
    headers: {
      cookie: session.cookie,
      __RequestVerificationToken: session.token,
      "content-type": "application/x-www-form-urlencoded",
      "x-requested-with": "XMLHttpRequest",
    },
    rawBody: new URLSearchParams({
      ...fields,
      __RequestVerificationToken: session.token,
    }).toString(),
  });
}
