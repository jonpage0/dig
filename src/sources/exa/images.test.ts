import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect, Layer } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { FreeHttp, makeFreeClient, makePaidClient, PaidHttp } from "../../core/http.ts";
import { decodeActionArgs, executeAction, type ActionContext } from "../../core/plugin.ts";
import { exaImagesAction, pagePictures, pictureInfo } from "./images.ts";

function png(width: number, height: number, bytes = 64): Uint8Array {
  const out = new Uint8Array(bytes);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(out.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return out;
}

function jpeg(width: number, height: number): Uint8Array {
  const out = new Uint8Array(64);
  // An APP0 segment first, so the size is found by walking the markers.
  out.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  out.set([0xff, 0xc2, 0x00, 0x11, 0x08], 20);
  new DataView(out.buffer).setUint16(25, height);
  new DataView(out.buffer).setUint16(27, width);
  return out;
}

const picture = (bytes: Uint8Array, type = "image/png") =>
  new Response(bytes as BodyInit, { headers: { "content-type": type } });
const page = (html: string) => new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });

async function look(links: string[], handler: (url: URL) => Response) {
  const seen: string[] = [];
  const kept: { label: string; status: number | string; body: unknown }[] = [];
  const base = HttpClient.make((req) =>
    Effect.sync(() => {
      seen.push(req.url);
      return HttpClientResponse.fromWeb(req, handler(new URL(req.url)));
    }),
  );
  const ctx: ActionContext = {
    digId: "test-dig",
    project: "/tmp",
    keep: (label, status, body) => kept.push({ label, status, body }),
    progress: () => {},
    signal: new AbortController().signal,
  };
  const res = await Effect.runPromise(
    executeAction(exaImagesAction, { links }, ctx).pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(FreeHttp, makeFreeClient(base, { resolveDns: false, retries: 0 })),
          Layer.succeed(PaidHttp, makePaidClient(base, { resolveDns: false })),
        ),
      ),
    ),
  );
  return { res, seen, kept };
}

describe("exa_images", () => {
  it("returns a page's pictures and a direct picture as pixels, free, and retains only their links", async () => {
    const shot = png(1200, 800);
    const { res, kept } = await look(["https://example.com/work", "https://cdn.example.com/a.jpg"], (url) =>
      url.pathname === "/work"
        ? page(`<title>The  work</title><img src="/one.png" alt="A folded &quot;poster&quot;"><img src="/two.png"><img src="/three.png">
            <img src="/four.png"><img src="/five.png" alt="Fifth">`)
        // The host mislabels its JPEG: the type sent on comes from the bytes.
        : url.pathname === "/a.jpg" ? picture(jpeg(640, 480), "image/png") : picture(shot),
    );
    assert.equal(exaImagesAction.billing, "free");
    assert.equal(res.status, "success");
    assert.deepEqual(res.details?.cost, []);
    // Two links share eight pictures: four from the page, then the direct one.
    assert.deepEqual(res.images?.map((i) => i.mimeType), [...Array(4).fill("image/png"), "image/jpeg"]);
    assert.match(res.text, /^5 pictures shown, from 2 of 2 links/);
    assert.match(res.text, /1\. Page "The work" https:\/\/example\.com\/work\n- Picture 1: https:\/\/example\.com\/one\.png · 1200×800 · alt: "A folded \\"poster\\""/);
    assert.match(res.text, /Also on the page \(1\):\n {2}- https:\/\/example\.com\/five\.png · alt: "Fifth"/);
    assert.match(res.text, /Picture 5: https:\/\/cdn\.example\.com\/a\.jpg · 640×480/);
    assert.equal(kept.length, 2);
    const retained = JSON.stringify(kept);
    assert.ok(!retained.includes(Buffer.from(shot).toString("base64")));
    assert.match(retained, /five\.png","title":"Fifth","result":"not opened"/);
  });

  it("follows public redirects, resolves links from where the page answered, and never opens a private address", async () => {
    const { res, seen } = await look(
      ["https://example.com/moved", "https://example.com/trap.png", "http://127.0.0.1:47811/health", "http://169.254.169.254/x.png"],
      (url) => {
        if (url.pathname === "/moved") return new Response(null, { status: 302, headers: { location: "https://studio.example.org/work/" } });
        if (url.pathname === "/trap.png") return new Response(null, { status: 302, headers: { location: "http://192.168.1.1/admin.png" } });
        if (url.pathname === "/work/") return page('<img src="http://10.0.0.5/inside.png"><img src="hop.png"><img src="mine.png">');
        if (url.pathname === "/work/hop.png") return new Response(null, { status: 301, headers: { location: "http://localhost/secret.png" } });
        return picture(png(900, 900));
      },
    );
    assert.equal(res.status, "partial");
    assert.equal(res.images?.length, 1);
    assert.match(res.text, /https:\/\/example\.com\/moved → https:\/\/studio\.example\.org\/work\//);
    assert.match(res.text, /Picture 1: https:\/\/studio\.example\.org\/work\/mine\.png/);
    assert.equal(res.text.match(/not opened: no such host, or not a public web address/g)?.length, 5);
    assert.ok(seen.every((url) => /^https:\/\/(example\.com|studio\.example\.org)\//.test(url)), seen.join("\n"));
  });

  it("holds its caps: links, pictures, bytes per picture and per call, and sizes a model would refuse", async () => {
    assert.equal(decodeActionArgs(exaImagesAction, { links: [] }).ok, false);
    assert.equal(decodeActionArgs(exaImagesAction, { links: Array(9).fill("https://example.com/") }).ok, false);

    const many = Array.from({ length: 40 }, (_, i) => `<img src="/p${i}.png">`).join("");
    const one = await look(["https://example.com/"], (url) => (url.pathname === "/" ? page(many) : picture(png(500, 500))));
    assert.equal(one.res.images?.length, 8);
    assert.equal(one.seen.length, 9);
    assert.match(one.res.text, /Also on the page \(32, first 24 listed\)/);

    // A tiny picture on a page is an icon. One asked for by its own link is shown.
    const tiny = await look(["https://example.com/", "https://example.com/dot.png"], (url) =>
      url.pathname === "/" ? page('<img src="/dot.png">') : picture(png(90, 60)),
    );
    assert.equal(tiny.res.images?.length, 1);
    assert.match(tiny.res.text, /Not shown \(only 90×60\)[\s\S]*Picture 1: https:\/\/example\.com\/dot\.png/);

    const mb = 1024 * 1024;
    const sizes: Record<string, () => Response> = {
      "/big.png": () => picture(png(3000, 3000, 4 * mb + 1)),
      "/tall.png": () => picture(png(400, 9000)),
      "/not.jpg": () => picture(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>".padEnd(64)), "image/jpeg"),
    };
    const refused = await look(Object.keys(sizes).map((p) => `https://example.com${p}`), (url) => sizes[url.pathname]());
    assert.equal(refused.res.status, "failed");
    assert.equal(refused.res.images, undefined);
    for (const why of [/larger than 4 MB/, /400×9000, too large/, /not a JPEG, PNG, WebP or GIF/]) assert.match(refused.res.text, why);

    const heavy = await look([1, 2, 3, 4].map((n) => `https://example.com/${n}.png`), () => picture(png(3000, 3000, 3.5 * mb)));
    assert.equal(heavy.res.images?.length, 3);
    assert.match(heavy.res.text, /Not shown \(this call is full; open it on its own\): https:\/\/example\.com\/4\.png/);
  });

  it("stops at a host that refuses, and tells a page with no pictures from a page that failed", async () => {
    const { res, seen } = await look(["https://example.com/"], (url) =>
      url.pathname === "/" ? page('<img src="/a.png"><img src="/b.png"><img src="/c.png">') : new Response("no", { status: 403 }),
    );
    assert.equal(seen.length, 2);
    assert.equal(res.status, "failed");
    assert.match(res.text, /the host answered HTTP 403/);

    const bare = await look(["https://example.com/"], () => page("<div id=root></div><script src=app.js></script>"));
    assert.equal(bare.res.status, "empty");
    assert.match(bare.res.text, /A script may add them/);
    const gone = await look(["https://example.com/"], () => new Response("gone", { status: 404, headers: { "content-type": "text/html" } }));
    assert.equal(gone.res.status, "failed");
    assert.match(gone.res.text, /^ERROR: No picture could be shown\.[\s\S]*HTTP 404/);
  });

  it("reads what a page names: size variants once, lazy and background pictures, and page furniture last", () => {
    const { title, pictures } = pagePictures(
      `<title>Set</title><meta property="og:image" content="/iiif/77/full/600,/0/default.jpg">
       <nav><img src="/menu.jpg"></nav>
       <img src="/logo.png?utm_source=x" alt="Studio logo">
       <img src="/iiif/77/full/1400,/0/default.jpg" alt="Front">
       <img src="data:image/gif;base64,R0" data-src="/lazy.jpg">
       <img srcset="/c,w_400/x.jpg 400w, /c,w_1200/x.jpg 1200w,/c,w_3000/x.jpg 3000w" src="/x.jpg">
       <img src="https://upload.example.org/w/a/ab/Map.jpg"><img src="https://thumb.example.org/w/thumb/a/ab/Map.jpg/500px-Map.jpg">
       <picture><source srcset="/drawn.webp 1x, /drawn@2x.webp 2x"><img alt="Drawn"></picture>
       <img src="/plan-300x200.png"><img src="/plan.png">
       <img src="/render?id=1"><img src="/render?id=2">
       <div style="background-image: url('/wall.jpg')"></div><video poster="/still.jpg"></video>
       <img src="/iconic-lexicon.jpg">`,
      "https://example.com/set/",
    );
    assert.equal(title, "Set");
    assert.deepEqual(pictures.map((p) => p.url.replace("https://example.com", "")), [
      "/iiif/77/full/1400,/0/default.jpg", "/lazy.jpg", "/c,w_1200/x.jpg",
      // The two sizes of one MediaWiki file count once.
      "https://thumb.example.org/w/thumb/a/ab/Map.jpg/500px-Map.jpg", "/drawn@2x.webp", "/plan.png",
      "/render?id=1", "/render?id=2", "/wall.jpg", "/still.jpg", "/iconic-lexicon.jpg", "/menu.jpg", "/logo.png",
    ]);
    assert.equal(pictures[0].alt, "Front");
  });

  it("works through a hostile page quickly and names a bounded number of pictures", () => {
    const n = 500_000;
    const read = (html: string) => pagePictures(html, "https://example.com/").pictures.length;
    const started = Date.now();
    assert.equal(read(`<img src="/first.png">${"<div>".repeat(n)}<img src="/deep.png">`), 1);
    assert.equal(read(Array.from({ length: 5_000 }, (_, i) => `<img src="/${i}.png">`).join("")), 300);
    for (const html of [
      `<img srcset="${"a".repeat(n)} b">`, `<img srcset="${"1,".repeat(n)}">`, `<img src="/thumb/${"1".repeat(n)}">`,
      `<div style="background:url(${" ".repeat(n)})"></div>`, `<title>${" x".repeat(n)}`,
    ]) read(html);
    assert.ok(Date.now() - started < 3_000, `${Date.now() - started} ms`);
  });

  it("reads type and size from the bytes", () => {
    assert.deepEqual(pictureInfo(jpeg(1024, 768)), { type: "image/jpeg", width: 1024, height: 768 });
    assert.deepEqual(pictureInfo(png(10, 20)), { type: "image/png", width: 10, height: 20 });
    const webp = new Uint8Array(40);
    webp.set(new TextEncoder().encode("RIFF____WEBPVP8X"));
    webp.set([0xff, 0x03, 0x00, 0xff, 0x02, 0x00], 24);
    assert.deepEqual(pictureInfo(webp), { type: "image/webp", width: 1024, height: 768 });
    const gif = new Uint8Array(40);
    gif.set(new TextEncoder().encode("GIF89a"));
    gif.set([0x40, 0x01, 0xc8, 0x00], 6);
    assert.deepEqual(pictureInfo(gif), { type: "image/gif", width: 320, height: 200 });
    assert.equal(pictureInfo(new TextEncoder().encode("<!doctype html><p>not a picture at all")), null);
    assert.equal(pictureInfo(new Uint8Array(4)), null);
  });
});
