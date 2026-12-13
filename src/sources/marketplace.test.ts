import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Effect, Layer } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { FreeHttp, makeFreeClient, makePaidClient, PaidHttp, type RetainedResponse } from "../core/http.ts";
import { decodeActionArgs, executeAction, type ActionContext } from "../core/plugin.ts";
import { registerSecret } from "../core/secrets.ts";
import { catalogMetaFromPlugins, makeConfigLayer, makeKeysLayer } from "../core/config.ts";
import { makeSetupLayer, SetupService } from "../core/setup.ts";
import { ProgressHub } from "../core/progress.ts";
import { ACCOUNTS, SOURCES, actionByName } from "./index.ts";
import { parseListing } from "./commerce/market-items.ts";

const saved = { JUSTONE_API_KEY: process.env.JUSTONE_API_KEY, JUSTONE_BASE_URL: process.env.JUSTONE_BASE_URL,
  NEXSCOPE_API_KEY: process.env.NEXSCOPE_API_KEY };
const privateValue = "fixture:token+kept/private";
before(() => {
  process.env.JUSTONE_API_KEY = privateValue;
  process.env.NEXSCOPE_API_KEY = "fixture-nexscope";
  delete process.env.JUSTONE_BASE_URL;
  registerSecret(privateValue);
});
after(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

type Args = Record<string, unknown>;
async function run(name: string, args: Args, replies: unknown[] = [], recoverId?: string) {
  const requests: { url: URL; method: string; body: Args; auth?: string }[] = [];
  const retained: RetainedResponse[] = [];
  const ids: string[] = [];
  const action = actionByName(name)?.action;
  assert.ok(action, name);
  const decoded = decodeActionArgs(action, args);
  assert.ok(decoded.ok);
  const http = HttpClient.make(req => Effect.sync(() => {
    const body = req.body._tag === "Uint8Array" ? JSON.parse(new TextDecoder().decode(req.body.body)) : {};
    requests.push({ url: new URL(req.url), method: req.method, body, auth: req.headers.authorization });
    const reply = replies[requests.length - 1];
    const response = reply instanceof Response ? reply : typeof reply === "string" ? new Response(reply)
      : Response.json(reply ?? { code: 0, data: null });
    return HttpClientResponse.fromWeb(req, response);
  }));
  const layer = Layer.merge(
    Layer.succeed(PaidHttp, makePaidClient(http, { resolveDns: false })),
    Layer.succeed(FreeHttp, makeFreeClient(http, { resolveDns: false, retries: 0 })),
  );
  const ctx: ActionContext = {
    digId: "study", project: "/tmp", signal: new AbortController().signal,
    keep: (label, status, body) => retained.push({ label, status, body }),
    progress() {}, reportRemoteJobId(id) { ids.push(id); },
  };
  const operation = recoverId === undefined ? executeAction(action, decoded.args, ctx)
    : action.reconcile!(recoverId, decoded.args, ctx);
  const result = await Effect.runPromise(operation.pipe(Effect.provide(layer)));
  assert.ok(result);
  return { requests, retained, ids, result, details: result.details ?? {} };
}
const search = "commerce_market_search", product = "commerce_market_product", reviews = "commerce_market_reviews";
const key = "1234567890123456789";
const image = "https://cbu01.alicdn.com/img/ibank/fixture.jpg";
const ok = (data: unknown) => ({ code: 0, data });

test("Taobao and Tmall preserve IDs, mixed-store classification, original prices and token redaction", async () => {
  const data = { model: { success: true, page: { totalPages: 5, totalItems: 48 }, itemList: [
    { itemId: "REPLACE", userType: 0, itemType: "b", itemName: "键盘", priceYuanDouble: 20, discntPriceYuan: 10, orderPayUV: "200+" },
    { itemId: "222", userType: 1, itemType: "b", itemName: "键帽", shopId: "233" },
  ] } };
  const raw = JSON.stringify({ code: 0, data, requestParams: { token: privateValue } }).replace('"REPLACE"', key);
  const check = await run(search, { marketplace: "taobao", query: "键盘", page: 2, sort: "price_desc", min_price: 1 }, [raw]);
  assert.equal(check.requests.length, 1);
  const url = check.requests[0].url;
  assert.equal(url.hostname, "api.justoneapi.com");
  assert.equal(url.pathname, "/api/taobao/search-item-list/v1");
  assert.equal(url.searchParams.get("token"), privateValue);
  assert.equal(url.searchParams.get("sort"), "_bid");
  assert.equal(url.searchParams.get("tmall"), "false");
  assert.equal(url.searchParams.get("startPrice"), "1");
  assert.doesNotMatch(JSON.stringify([check.retained, check.result]), /fixture:token|fixture%3Atoken/);
  const items = check.details.items as Args[];
  assert.deepEqual(items.map(i => i.market), ["taobao", "tmall"]);
  assert.deepEqual([items[0].id, items[0].price, items[0].promotion, items[0].buyers], [key, "20", "10", "200+"]);
  assert.equal(check.details.nextPage, 3);
  assert.equal(check.details.cost, null);
  const mall = await run(search, { marketplace: "tmall", query: "键帽" }, [ok(JSON.stringify(data))]);
  assert.equal(mall.requests[0].url.searchParams.get("tmall"), "true");
  assert.equal(mall.result.status, "partial");
  assert.deepEqual((mall.details.items as Args[]).map(i => i.id), ["222"]);
});

test("search handles AliExpress promotions separately from list price and passes market filters", async () => {
  const r = await run(search, { marketplace: "aliexpress", query: "knob", sort: "sales", region: "DE", currency: "EUR", locale: "de_DE" },
    [ok({ result: { base: { totalResults: "128" }, resultList: [{ item: {
      title: "Blue knob", itemId: key, sku: { def: { price: null, promotionPrice: 0.99 } }, sales: "1200",
    } }] } })]);
  assert.equal(r.requests[0].url.searchParams.get("sort"), "salesDesc");
  assert.equal(r.requests[0].url.searchParams.get("region"), "DE");
  const item = (r.details.items as Args[])[0];
  assert.equal(item.price, undefined);
  assert.equal(item.promotion, "0.99");
  assert.equal(item.id, key);
  assert.ok(r.result.text.includes("DE/EUR"));
});

test("1688 image and keyword searches keep tiers, order minimum and supplier claims separate", async () => {
  const data = { items: [{ item_id: key, title: "Bracket", price: "3", moq: 10, quantity_prices: [
    { begin_num: 10, end_num: 100, price: "3" }, { begin_num: 101, price: "2" },
  ], shop_info: { member_id: "member123", is_factory: false, is_super_factory: false }, is_ad: true }], has_next_page: true };
  const r = await run("commerce_image_search", { image_url: image, query: "支架", limit: 4, strict: true }, [ok(data)]);
  assert.equal(r.requests.length, 1);
  assert.equal(r.requests[0].url.searchParams.get("strictMode"), "true");
  assert.equal(r.requests[0].url.searchParams.get("keywords"), "支架");
  const item = (r.details.items as Args[])[0];
  assert.equal((item.seller as Args).factory, false);
  assert.equal(item.sponsored, true);
  assert.equal((item.wholesaleTiers as Args[])[1].from, "101");
  assert.equal(item.minOrder, "10");
  assert.equal(r.details.nextPage, 2);
  assert.equal((await run(search, { marketplace: "1688", query: "支架", super_factory: true }, [ok(data)])).requests[0].url.searchParams.get("isSuperFactory"), "true");
});

test("invalid markets, conflicting IDs, ignored filters and unsuitable image URLs stop before a paid call", async () => {
  const bad: [string, Args][] = [
    [search, { marketplace: "aliexpress", query: " " }],
    [search, { marketplace: "1688", query: "test", min_price: 2, max_price: 1 }],
    [search, { marketplace: "taobao", query: "test", provider: "nexscope" }],
    [search, { marketplace: "jd", query: "test", sort: "sales" }],
    [search, { marketplace: "1688", query: "keyboard", provider: "nexscope" }],
    [search, { marketplace: "aliexpress", query: "unit", provider: "nexscope", region: "GB" }],
    [product, { url: "https://item.taobao.com/item.htm?id=1", marketplace: "jd" }],
    [product, { url: "https://item.taobao.com/item.htm?id=1", item_id: "1" }],
    [product, { marketplace: "taobao", item_id: "123", site: "US" }],
    [reviews, { marketplace: "aliexpress", item_id: "123" }],
    ["commerce_supplier", { marketplace: "1688", kind: "profile", query: "abc" }],
    ["commerce_supplier", { marketplace: "tmall", kind: "factories", query: "abc" }],
    ...["https://notalicdn.com/img.jpg", image + "?token=no", "https://a.alicdn.com@example.invalid/i.jpg"].map(
      image_url => ["commerce_image_search", { image_url }] as [string, Args]),
  ];
  for (const [name, args] of bad) {
    const r = await run(name, args);
    assert.equal(r.result.status, "failed", JSON.stringify(args));
    assert.deepEqual(r.details.cost, []);
    assert.equal(r.requests.length, 0);
  }
  assert.equal(decodeActionArgs(actionByName(search)!.action, { query: "a", marketplace: "1688", pagez: 2 }).ok, false);
  assert.equal(decodeActionArgs(actionByName(search)!.action, { query: "a", marketplace: "alibaba.com" }).ok, false);
});

test("product links resolve canonically, preserve exact SKUs, and reject mismatched items", async () => {
  assert.equal(parseListing("https://detail.tmall.com/item.htm?id=123&tracking=test")?.market, "tmall");
  assert.equal(parseListing("https://item.taobao.com.example.invalid/item.htm?id=1"), undefined);
  assert.equal(parseListing("https://item.taobao.com/item.htm?id=12&id=34"), undefined);
  assert.equal(parseListing("https://m.jd.com/product/123.html")?.id, "123");
  assert.equal(parseListing("https://www.goofish.com/item?id=321")?.id, "321");
  const args = { url: "https://detail.1688.com/offer/123.html?spm=tracking", sku_id: key };
  const page = { item_id: 123, title: "Knobs", main_imgs: [image], price_info: { price_min: "3.10", price_max: "4.00" },
    moq: 2, offer_unit: "个", shop_info: { seller_member_id: "member123" },
    skus: [{ skuid: "45", stock: 10 }, { skuid: key, sale_price: "4", props_names: "蓝色", stock: 0 }] };
  const r = await run(product, args, [ok(page)]);
  assert.equal(r.result.status, "success");
  assert.equal(r.requests[0].url.searchParams.get("itemId"), "123");
  assert.equal(r.requests[0].url.searchParams.has("spm"), false);
  assert.equal(r.details.low, "3.10");
  assert.equal(r.details.variantsReturned, 2);
  assert.deepEqual(r.details.variants, [{ skuId: key, selection: "蓝色", price: "4", stock: "0" }]);
  assert.equal((await run(product, { ...args, sku_id: "111" }, [ok(page)])).result.status, "partial");
  assert.equal((await run(product, args, [ok({ ...page, item_id: 555 })])).result.status, "failed");
});

test("reviews retain variant-specific follow-ups, not reviewer profiles or invented stars", async () => {
  const args = { marketplace: "taobao", item_id: "101", sort: "latest" };
  const r = await run(reviews, args, [ok({ comments: [
    { rateId: key, content: "Fits.", rate: "1", auction: { aucNumId: "101", sku: "Blue" },
      appendList: [{ content: "Faded." }], user: { nick: "hidden reviewer" } },
    { rateId: "2", content: "Different item", auction: { aucNumId: "102" } },
  ], hasNextPage: false })]);
  assert.equal(r.requests[0].url.searchParams.get("orderType"), "feedbackdate");
  assert.equal(r.result.status, "partial");
  assert.deepEqual(r.details.reviews, [{ reviewId: key, text: "Fits.", ratingCode: "1", variant: "Blue", followUps: ["Faded."] }]);
  const b = await run(reviews, { marketplace: "1688", item_id: "56" }, [
    ok({ item_id: "56", list: [{ id: "7", sku_map: "Color: Gold", feedback: "Fits.", rate_star: 5 }] }),
  ]);
  assert.equal((b.details.reviews as Args[])[0].variant, "Color: Gold");
});

test("supplier profiles and catalogs preserve identity and avoid publishing contact information in summaries", async () => {
  const profile = await run("commerce_supplier", { kind: "profile", marketplace: "1688", member_id: "sample" }, [
    ok({ member_id: "sample", company_name: "Example", is_factory: false, contact_info: { phone: "omitted" } }),
  ]);
  assert.deepEqual(profile.details.supplier, { name: "Example", memberId: "sample", factory: false });
  const r = await run("commerce_supplier", { kind: "catalog", marketplace: "tmall", seller_id: "99", shop_id: "10" }, [
    ok({ items: [{ title: "Keyboard", itemId: key, totalSold: "100+" }], hasNextPage: true }),
  ]);
  assert.equal(r.requests[0].url.pathname, "/api/taobao/get-shop-item-list/v3");
  assert.equal(r.requests[0].url.searchParams.get("userId"), "99");
  assert.equal((r.details.items as Args[])[0].id, key);
  assert.equal(r.details.hasMore, true);
});

test("Nexscope submits once, reads its existing AliExpress task and meters the settled charge once", async () => {
  const status = { taskId: "task-9", status: "SUBMITTING", usage: { billingStatus: "PENDING", chargedCredits: 0 } };
  const ready = { ...status, status: "COMPLETED", result: { items: [{ itemId: key, title: "Volume knob" }] },
    usage: { chargedCredits: 11, billingStatus: "CHARGED" } };
  const args = { provider: "nexscope", marketplace: "aliexpress", query: "volume knob", limit: 3 };
  const r = await run(search, args, [ok(status), ok(ready)]);
  assert.equal(r.result.status, "success");
  assert.deepEqual(r.ids, ["task-9"]);
  assert.deepEqual(r.requests.map(x => [x.method, x.url.pathname]), [
    ["POST", "/aliexpress/productSearch"], ["GET", "/aliexpress/tasks/task-9"],
  ]);
  assert.deepEqual(r.requests[0].body, { keyword: "volume knob", pageNum: 1, limit: 3 });
  assert.ok(r.requests.every(x => x.auth === "Bearer fixture-nexscope"));
  assert.deepEqual(r.details.cost, [{ amount: 11, unit: "Nexscope credits" }]);
  assert.equal(r.retained.length, 2);
  const recovered = await run(search, args, [ok(ready)], "task-9");
  assert.deepEqual(recovered.requests.map(r => r.method), ["GET"]);
  assert.deepEqual(recovered.details.cost, r.details.cost);
  const mismatch = await run(search, args, [ok({ ...ready, taskId: "task-10" })], "task-9");
  assert.equal(mismatch.result.status, "failed");
  assert.equal(mismatch.details.cost, null);
  const pending = await run(search, args, [ok(status)], "task-9");
  assert.equal(pending.result.status, "failed");
  assert.equal(pending.details.cost, null);
  assert.equal(pending.requests.length, 1);
});

test("Nexscope 1688 routes send exact identifiers and keep wholesale and one-piece prices distinct", async () => {
  const r = await run(product, { marketplace: "1688", item_id: key, provider: "nexscope" }, [
    ok({ offerId: key, subject: "Example", skuList: [{ skuId: "7", amountOnSale: 0, retailPrice: "4.80", price: "4.20" }],
      saleInfo: { retailPrice: "4.80", priceRanges: [{ startQuantity: 2, price: "4.20" }] }, costToken: 7 }),
  ]);
  assert.deepEqual(r.requests[0].body, { offerId: key });
  assert.deepEqual(r.details.tiers, [{ from: "2", price: "4.20" }]);
  assert.equal(r.details.onePiecePrice, "4.80");
  assert.equal(r.details.price, undefined);
  assert.equal(r.details.cost, null);
  const h = await run(search, { marketplace: "1688", query: "线材", factory_only: true, max_moq: 10, days: 7,
    provider: "nexscope", limit: 2, sort: "sales" }, [ok({ products: [{ offerId: key, title: "Cable", price: 4.2 }] })]);
  assert.equal(h.result.status, "success");
  assert.deepEqual(h.requests[0].body, { keyWord: "线材", pageIndex: 1, pageSize: 10, cycle: "7",
    endStartQuantity: 10, companyType: 2, sortField: "saleCount7d", sortType: "desc" });
  const i = await run("commerce_image_search", { provider: "nexscope", image_url: image, factory_only: true },
    [ok({ products: [{ offerId: key, title: "Cable" }] })]);
  assert.equal(i.requests[0].body.filter, "certifiedFactory");
  assert.equal(i.requests[0].url.pathname, "/alibaba1688/imageSearch");
});

test("paid provider errors, missing funds and bad shapes never trigger resubmission or a provider switch", async () => {
  for (const [provider, reply] of [
    ["nexscope", { code: 13011, msg: "Not enough credits" }],
    ["justone", { code: 301, message: "send request again" }],
    ["justone", new Response("unavailable", { status: 503 })],
    ["justone", new Response("", { status: 302, headers: { location: "https://other.example/" } })],
    ["justone", "unreadable"],
    ["justone", ok({ unrelated: [] })],
  ] as const) {
    const r = await run(search, { provider, marketplace: "aliexpress", query: "test" }, [reply]);
    assert.equal(r.requests.length, 1);
    assert.equal(r.result.status, "failed");
    assert.equal(r.details.cost, null);
    assert.doesNotMatch(r.result.text, /send request again/i);
  }
  const args = { marketplace: "taobao", query: "keyboard" };
  assert.equal((await run(search, args, [ok({ model: { itemList: [] } })])).result.status, "empty");
  assert.equal((await run(search, args, [ok({ model: { page: { totalItems: 12 }, itemList: [] } })])).result.status, "partial");
  delete process.env.JUSTONE_API_KEY;
  try {
    const missing = await run(search, { marketplace: "aliexpress", query: "keyboard" });
    assert.match(missing.result.text, /JUSTONE_API_KEY/);
    assert.deepEqual(missing.details.cost, []);
    assert.equal(missing.requests.length, 0);
  } finally { process.env.JUSTONE_API_KEY = privateValue; }
});

test("China indices handle missing figures and invalid combinations without conflating indices with counts", async () => {
  const r = await run("china_social_trends", { platform: "douyin", keywords: ["键盘", "旋钮"],
    since: "2026-01-01", until: "2026-01-03" }, [ok({ items: [{ keyword: "键盘", points: [
      { date: "2026-01-02T00:00:00Z", search_index: 0, composite_index: 5 },
      { date: "2026-01-01T00:00:00Z", search_index: 1, composite_index: 4 },
    ] }] })]);
  assert.equal(r.requests[0].url.searchParams.get("keywords"), "键盘,旋钮");
  assert.equal(r.result.status, "partial");
  assert.deepEqual(r.details.missing, ["旋钮"]);
  assert.deepEqual((r.details.items as Args[])[0].latest, [["2026-01-01", 1, 4], ["2026-01-02", 0, 5]]);
  for (const args of [
    { platform: "wechat", keywords: ["test"] }, { platform: "baidu", date: "2026-02-29", keywords: ["test"] },
    { platform: "douyin", keywords: ["USB", "usb"], since: "2026-01-01", until: "2026-01-02" },
    { platform: "wechat", page: 2 }, { platform: "douyin", keywords: ["a,b"] },
  ]) assert.equal((await run("china_social_trends", args)).requests.length, 0);
});

test("WeChat rankings hand off canonical URLs to direct article read and do not forward arbitrary URLs", async () => {
  const url = "https://mp.weixin.qq.com/s?__biz=sample&mid=12&idx=1&sn=abc";
  const article = { rank_no: 1, title: "Article", wx_name: "Public", account_read_base: 21,
    read_num: 553, boost_ratio: 26.33, art_url: url + "&tracking=yes" };
  const r = await run("china_social_trends", { platform: "wechat", date: "2026-02-28" }, [
    ok({ stat_date: "2026-02-28", list: [article], has_more: false }),
  ]);
  const row = (r.details.items as Args[])[0];
  assert.equal(row.url, url);
  assert.equal(row.baseline, 21);
  const direct = await run("china_social_read", { platform: "wechat", target: row.url }, [ok({ title: "Article", text: "hello" })]);
  assert.equal(direct.details.excerpt, "hello");
  assert.equal(direct.requests[0].url.searchParams.get("articleUrl"), url);
  for (const target of ["https://mp.weixin.qq.com.example.net/s/abcd12", "http://127.0.0.1/s/abcd1234", "https://mp.weixin.qq.com/s?mid=2"]) {
    assert.equal((await run("china_social_read", { target, platform: "wechat" })).requests.length, 0);
  }
});

test("Just One reply page reports direct edges, preserves cursors and avoids X API usage units", async () => {
  const r = await run("x_reply_page", { post: "https://x.com/example/status/123", cursor: "start" }, [ok({
    status: "ok", next_cursor: "next", timeline: [
      { tweet_id: key, text: "Direct", screen_name: "owner", in_reply_to_status_id_str: "123", favorites: 0 },
      { tweet_id: "125", text: "Nested", conversation_id: "123", in_reply_to_status_id_str: key },
      { tweet_id: "126", text: "Unknown", conversation_id: "123" },
    ],
  })]);
  assert.equal(r.requests[0].url.searchParams.get("tweetId"), "123");
  assert.equal(r.details.cost, null);
  assert.equal(r.details.direct, 1);
  assert.equal(r.details.nextCursor, "next");
  assert.deepEqual((r.details.items as Args[]).map(x => x.link), ["direct", "other-parent", "unlinked"]);
});


test("shop scores require both requested IDs in the same seller record", async () => {
  const params = { marketplace: "tmall", kind: "profile", seller_id: "12", shop_id: "34" };
  const store = { shopName: "Supplier", shopId: 34, sellerId: 12, descriptionMatchScore: "4.8", serviceScore: "4.7", deliverScore: "4.9" };
  const payload = (shopList: Args[]) => ok({ httpData: { shopListModuleResponse: { shopList } } });
  const result = await run("commerce_supplier", params, [payload([{ ...store, sellerId: "3" }, store])]);
  assert.equal(result.requests[0].url.pathname, "/api/taobao/get-shop-item-list/v2");
  assert.equal(result.result.status, "success");
  assert.equal((result.details.ratings as Args[]).length, 3);
  assert.equal((await run("commerce_supplier", params, [payload([{ ...store, sellerId: "3" }, { ...store, shopId: "4" }])])).result.status, "failed");
});

test("independent providers have accurate no-key, partial and complete setup states", async t => {
  const dir = await mkdtemp(join(tmpdir(), "dig-multi-provider-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sources = SOURCES.filter(s => ["commerce", "china-social"].includes(s.id));
  const meta = catalogMetaFromPlugins(sources);
  const layer = makeSetupLayer(sources, ACCOUNTS).pipe(Layer.provide(Layer.mergeAll(
    makeConfigLayer(dir, meta), makeKeysLayer(dir, meta, {}), ProgressHub.Live,
  )));
  await Effect.runPromise(Effect.gen(function* () {
    const setup = yield* SetupService;
    const none = yield* setup.snapshot();
    assert.equal(none.sources.find(s => s.id === "china-social")?.readiness, "needs_setup");
    assert.equal(none.sources.find(s => s.id === "commerce")?.readiness, "partial");
    yield* setup.saveKeys({ JUSTONE_API_KEY: "sample-justone" });
    const just = yield* setup.snapshot();
    assert.ok(just.sources.every(s => s.readiness === "partial"));
    assert.ok(just.sources.every(s => s.optionalKeys.some(k => k.name === "JUSTONE_API_KEY" && k.set)));
    assert.deepEqual(just.accounts.find(a => a.id === "justone")?.sources.toSorted(), ["china-social", "commerce"]);
    yield* setup.saveKeys({ SCRAPEDO_API_TOKEN: "sample-scrapedo", NEXSCOPE_API_KEY: "sample-nexscope", TIKHUB_API_KEY: "sample-tikhub" });
    assert.ok((yield* setup.snapshot()).sources.every(s => s.readiness === "ready"));
  }).pipe(Effect.provide(layer)));
});

test("a store share keeps only shop evidence and never follows the invitation or pays a second provider", async () => {
  const args = { url: "https://a.aliexpress.com/_testLink?ref=sensitive" };
  const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });
  const result = await run("commerce_resolve", args, [
    redirect("https://m.aliexpress.com/store/v3/home.html?shopId=765&sellerId=456&invitationCode=secret"),
  ]);
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].url.search, "");
  assert.equal(result.details.kind, "store");
  assert.equal(result.details.id, "765");
  assert.equal(result.details.sellerId, "456");
  assert.equal(result.details.url, "https://www.aliexpress.com/store/765");
  assert.doesNotMatch(JSON.stringify([result.details, result.retained]), /invitation|secret|sensitive/);
  assert.deepEqual(result.details.cost, []);
  for (const location of ["https://unrelated.example/item/123.html", "https://www.amazon.com/dp/B012345678", "http://127.0.0.1"]) {
    const refused = await run("commerce_resolve", args, [redirect(location)]);
    assert.equal(refused.requests.length, 1);
    assert.equal(refused.result.status, "failed");
  }
  const hit = await run("commerce_resolve", args, [redirect("https://www.aliexpress.us/item/345.html?sku_id=888&tag=p")]);
  assert.equal(hit.details.kind, "product");
  assert.equal(hit.details.variantId, "888");
  assert.equal(hit.details.url, "https://www.aliexpress.us/item/345.html");
});

test("public product references preserve market and selected option locally across sellers", async () => {
  for (const [url, market, id, variant] of [
    ["https://www.amazon.com/part/dp/b012345678/ref=x", "amazon", "B012345678"],
    ["https://m.ebay.co.uk/itm/part/123456789012?var=222222222222", "ebay", "123456789012", "222222222222"],
    ["https://www.alibaba.com/product-detail/Part-A_1601234567890.html?spm=xx", "alibaba", "1601234567890"],
    ["https://detail.1688.com/offer/456.html", "1688", "456"],
    ["https://item.taobao.com/item.htm?id=456&skuId=9898", "taobao", "456", "9898"],
  ]) {
    const r = await run("commerce_resolve", { url });
    assert.deepEqual([r.details.kind, r.details.marketplace, r.details.id, r.details.variantId], ["product", market, id, variant]);
    assert.equal(r.requests.length, 0);
  }
  for (const url of ["https://www.amazon.com/dp/B012345678extra", "https://www.ebay.com/itm/123456789012?var=1&var=2",
    "https://a.aliexpress.com.invalid/_abc", "https://user:pass@a.co/d/abc123", "https://m.aliexpress.com/store/v3/home.html?shopId=1&shopId=2"]) {
    const r = await run("commerce_resolve", { url });
    assert.equal(r.result.status, "failed");
    assert.equal(r.requests.length, 0);
  }
});

test("Shopify matches the selected public variant, keeps raw amounts and never defaults to the cheaper one", async () => {
  const product = { id: 111, handle: "part", title: "Part", variants: [
    { id: 11, title: "Bare", price: 105, sku: "B" }, { id: key, title: "Full", price: 5170, sku: "F",
      available: false, featured_image: { product_id: 111, src: "//cdn.shopify.com/s/files/1/22/files/kit.jpg" } },
  ] };
  const page = "https://shop.example/en-us/collections/tools/products/part";
  const r = await run("commerce_storefront", { url: page + "?variant=" + key + "&utm=test" }, [product]);
  assert.equal(r.requests[0].url.href, "https://shop.example/en-us/products/part.js");
  const variants = r.details.variants as Args[];
  assert.equal(variants.length, 1);
  assert.deepEqual([variants[0].id, variants[0].sku, variants[0].priceRaw, variants[0].available],
    [key, "F", "5170", false]);
  assert.equal(r.details.currency, undefined);
  const missing = await run("commerce_storefront", { url: page + "?variant=88" }, [product]);
  assert.equal(missing.result.status, "partial");
  assert.equal(missing.details.variants, undefined);
  assert.equal((await run("commerce_storefront", {url: page}, [{ ...product, handle: "other" }])).result.status, "failed");
  for (const url of [page + "?variant=11&variant=12", "https://localhost/products/part",
    "https://example.org/cart.js", "https://example.org/products/part/checkout", "http://shop.example/products/part"]) {
    const ref = await run("commerce_storefront", { url });
    assert.equal(ref.requests.length, 0);
    assert.equal(ref.result.status, "failed");
  }
});

test("a public photo conversion is one explicit POST and only a separate request can search", async () => {
  const ref = "/search/imgextra4/100000000000124.jpg";
  for (const image_url of ["https://m.media-amazon.com/images/I/51ABC-xyz._AC_.jpg",
    "https://i.ebayimg.com/images/g/abc~ef/s-l1600.webp", "https://cdn.shopify.com/s/files/1/222/333/files/kit.png?v=123"]) {
    const r = await run("commerce_prepare_image", { image_url }, [ok({ image_url: ref })]);
    assert.equal(r.requests.length, 1);
    assert.equal(r.requests[0].method, "POST");
    assert.deepEqual(r.requests[0].body, { url: image_url, searchApiEndpoint: "standard" });
    assert.equal(r.details.imageReference, ref);
    assert.equal(r.details.cost, null);
  }
  const search = await run("commerce_image_search", { image_url: ref }, [ok({items: []})]);
  assert.equal(search.requests[0].url.searchParams.get("imgUrl"), ref);
  assert.equal((await run("commerce_image_search", { image_url: ref, provider: "nexscope" })).requests.length, 0);
  for (const image_url of ["https://m.media-amazon.com/images/I/test.jpg?signature=xx",
    "https://cdn.shopify.com/private/something.png", "https://i.ebayimg.com.evil.test/images/g/t/s-l50.jpg",
    "/search/imgextra5/../uploads/x.jpg", "data:image/jpeg;base64,test", "file:///photo.jpg"]) {
    assert.equal((await run("commerce_prepare_image", { image_url })).requests.length, 0);
  }
  const bad = await run("commerce_prepare_image", { image_url: "https://i.ebayimg.com/images/g/abc/s-l500.jpg" },
    [ok({ image_url: "https://custom.example/x.jpg" })]);
  assert.equal(bad.result.status, "failed");
  assert.equal(bad.requests.length, 1);
});

test("option photo joins use both IDs, retain packed weight and suppress missing dimensions", async () => {
  const buyerPhoto = "https://cbu01.alicdn.com/color.jpg";
  const page = { item_id: 600, title: "Kit", main_imgs: [image], created_at: 1600000000000,
    sku_props: [{pid: "0", values:[{vid: "0", imageUrl: image}, {vid:"2",imageUrl: buyerPhoto}]},
      {pid: "1", values:[{vid:"2", imageUrl:image}]}],
    skus: [
      { skuid:"6", props_ids:"0:2", sale_price:"399", package_info:{weight:2.35,length:0,height:0,width:0} },
      { skuid:"7", props_ids:"0:2;1:2", sale_price:"500" },
      { skuid:"8", props_ids:"1:2", sale_price:"200" },
      { skuid:"9", props_ids:"0:2", imageUrl:image, sale_price:"0" },
    ] };
  const r = await run(product, { marketplace:"1688", item_id:"600" }, [ok(page)]);
  const v = r.details.variants as Args[];
  assert.equal(r.details.listingCreatedAtMs, page.created_at);
  assert.equal(v[0].image, buyerPhoto);
  assert.deepEqual(v[0].package,{weight:2.35});
  assert.equal(v[1].image,undefined);
  assert.equal(v[2].image,image);
  assert.equal(v[3].image,image);
  assert.equal(v[3].price,"0");
  const wrongMarket = await run(product, {marketplace:"1688", item_id:"600"},
    [ok({...page, product_url:"https://item.taobao.com/item.htm?id=600"})]);
  assert.equal(wrongMarket.result.status, "failed");
});

test("automatic and rating-only text are marked but follow-ups remain readable", async () => {
  const r = await run(reviews, {marketplace:"taobao",item_id:"900"}, [ok({comments:[
    {content:"该用户未及时主动评价，系统默认好评",append:{content:"3 months later it cracked"}},
    {content:"该用户觉得商品非常赞，给出了五星好评"},
    {content:"系统默认好评并不可信，这是我自己买的"},
  ]})]);
  const list = r.details.reviews as Args[];
  assert.deepEqual(list.map(v=>v.template), ["automatic","rating-only",undefined]);
  assert.deepEqual(list[0].followUps,["3 months later it cracked"]);
});

test("1688 drawings require an echoed product identity, retain gallery positions and perform no image fetch", async () => {
  const sample = { item_id:"221", detail_imgs:[image,"https://other.example/image.png",image], detail_html:"ignore" };
  const r = await run("commerce_1688_gallery",{item_id:"221"},[ok(sample)]);
  assert.equal(r.result.status,"partial");
  assert.equal(r.requests.length,1);
  assert.deepEqual(r.details.images,[{position:1,url:image},{position:3,url:image}]);
  assert.equal((await run("commerce_1688_gallery",{item_id:"222"},[ok(sample)])).result.status,"failed");
});

test("domestic freight never presents a default, mismatched or missing rate as a quote for the province", async () => {
  const params = { item_id:"984", province:"广东", quantity:2, total_weight_kg:4.5 };
  const sample = { shipping_to:"广东省", total_quantity:2, total_weight:4.5, total_fee:0, unit:"kg" };
  const action = "commerce_1688_shipping";
  const r = await run(action,params,[ok(sample)]);
  assert.equal(r.requests[0].url.searchParams.get("totalWeight"),"4.5");
  assert.equal(r.requests[0].url.searchParams.get("totalQuantity"),"2");
  assert.equal(r.details.totalFee,"0");
  assert.equal(r.details.currency,undefined);
  assert.equal(r.details.scope,"China domestic");
  for (const patch of [{shipping_to:"default"}, {shipping_to:"北京"}, {total_weight:1}, {total_quantity:1}, {total_fee:null}]) {
    const response = await run(action,params,[ok({...sample,...patch})]);
    assert.equal(response.result.status,"partial");
    assert.equal(response.details.totalFee,undefined);
  }
});

test("order calculations keep the minimum, convert once and never fill absent costs with zero", async () => {
  const calc = "commerce_landed_cost";
  const args = { pack_price:"CNY 10.00", units_per_pack:3, minimum_packs:2, requested_units:1,
    domestic_shipping:"CNY 1.00", benchmark_usd:"10.00", basis:"estimate", fx:{cny_per_usd:"7.0000",as_of:"2026-01-15"} };
  const r = await run(calc,args);
  assert.equal(r.requests.length,0);
  assert.equal(r.result.status,"partial");
  assert.deepEqual([r.details.packs,r.details.extraUnits,r.details.subtotalUsd,r.details.benchmarkMinusSubtotalUsd],
    [2,5,"3.00","7.00"]);
  assert.deepEqual(r.details.missing,["international_shipping","duty","tax","fees"]);
  assert.equal(r.details.totalUsd,undefined);
  const full = await run(calc,{...args,requested_units:7,international_shipping:"USD 7.01",duty:"USD 0",tax:"USD 0.25",fees:"CNY 0.50"});
  assert.equal(full.result.status,"success");
  assert.equal(full.details.packs,3);
  assert.equal(full.details.totalUsd,"11.76");
  assert.equal(full.details.benchmarkMinusSubtotalUsd,"-1.76");
  const us = {pack_price:"USD 1.05",units_per_pack:1,minimum_packs:1,requested_units:3,basis:"quote"};
  assert.equal((await run(calc,us)).details.subtotalUsd,"3.15");
  const {fx,...noFx} = args;
  assert.equal((await run(calc,noFx)).result.status,"failed");
  for(const invalid of [{...fx,cny_per_usd:"0.0"},{...fx,as_of:"2026-02-31"}]) {
    assert.equal((await run(calc,{...args,fx:invalid})).result.status,"failed");
  }
  assert.equal((await run(calc,{...us,pack_price:"CNY 0.01",requested_units:1,fx:{...fx,cny_per_usd:"2"}})).details.subtotalUsd,"0.01");
});

test("a product URL's SKU controls the variant and an ambiguous choice never becomes a default quote", async () => {
  const url = "https://item.taobao.com/item.htm?id=123&skuId=789";
  const page = { item_id:123, title:"Widget", price_info:{price:1}, skus:[
    {skuid:"123",sale_price:1}, {skuid:"789",sale_price:35,stock:0},
  ] };
  const r = await run(product, {url}, [ok(page)]);
  assert.equal(r.details.selectedPrice, "35");
  assert.equal(r.details.selectedStock, "0");
  assert.equal((r.details.variants as Args[]).length, 1);
  for (const args of [{url,sku_id:"124"}, {url:url+"&sku_id=123"}, {url,variant_limit:3}]) {
    assert.equal((await run(product, args)).requests.length, 0);
  }
  const duplicate = await run(product, {url}, [ok({...page,skus:[...page.skus,{skuid:"789",sale_price:9}]})]);
  assert.equal(duplicate.result.status, "partial");
  assert.equal(duplicate.details.selectedPrice, undefined);
  assert.equal(duplicate.details.variants, undefined);
});
