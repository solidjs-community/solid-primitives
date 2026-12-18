/**
 * Shopify adapter tests.
 *
 * `live.json` / `conformance.json` were recorded from Shopify's public tokenless
 * mock store (https://mock.shop, Storefront API) by running this file with
 * `SHOPIFY_RECORD=1`. Replay matches by GraphQL operation name + canonical
 * variables, consuming exchanges in recording order. `docs.json` holds payloads
 * mock.shop cannot produce (Search & Discovery filters, stock warnings, bundles,
 * throttling), shaped after the 2026-10 schema and shopify.dev examples.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { checkCapabilities } from "../src/adapter.ts";
import { CommerceError, isCommerceError } from "../src/errors.ts";
import type { Fetch } from "../src/internal/http.ts";
import { operationName } from "../src/adapters/shopify/documents.ts";
import {
  publicCartId,
  SHOPIFY_DEFAULT_API_VERSION,
  shopifyAdapter,
  type ShopifyAdapterOptions,
} from "../src/adapters/shopify/index.ts";
import { toLanguageCode } from "../src/adapters/shopify/map.ts";
import { moneyProblems, runAdapterConformance } from "../src/testing/index.ts";
import type { CartRef, Market } from "../src/types.ts";

const RECORD = process.env.SHOPIFY_RECORD === "1";
const FIXTURES = join(import.meta.dirname, "fixtures", "shopify");
const STORE = "mock.shop";
const ENDPOINT = `https://${STORE}/api/${SHOPIFY_DEFAULT_API_VERSION}/graphql.json`;
const MARKET: Market = { country: "CA", language: "en", currencyCode: "CAD" };
const ctx = { market: MARKET };

// Recorded mock.shop catalog ids.
const SLIDES = "gid://shopify/Product/7982853619734";
const SLIDES_SMALL = "gid://shopify/ProductVariant/43695710371862";
const SLIDES_MEDIUM = "gid://shopify/ProductVariant/43695710404630";

interface Exchange {
  op: string;
  variables: Record<string, unknown>;
  status?: number;
  response: unknown;
}
interface Call {
  url: string;
  method?: string;
  headers: Record<string, string>;
  op: string;
  query: string;
  variables: Record<string, unknown>;
}

const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, val) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => (a < b ? -1 : 1)))
      : val,
  );

/** A recorded tape: records live in `SHOPIFY_RECORD=1` mode, replays otherwise. */
function tape(name: string) {
  const path = join(FIXTURES, `${name}.json`);
  const entries: Exchange[] = RECORD ? [] : JSON.parse(readFileSync(path, "utf8"));
  const used = new Set<number>();
  const calls: Call[] = [];
  const fetch: Fetch = async (input, init) => {
    const body = JSON.parse(String(init!.body));
    const op = operationName(body.query) ?? "anonymous";
    const variables = body.variables ?? {};
    calls.push({
      url: String(input),
      method: init!.method,
      headers: { ...(init!.headers as Record<string, string>) },
      op,
      query: body.query,
      variables,
    });
    if (RECORD) {
      const res = await globalThis.fetch(input, init);
      const json = JSON.parse(await res.text());
      delete json.extensions; // mock.shop marketing/cost metadata
      entries.push({ op, variables, status: res.status, response: json });
      return new Response(JSON.stringify(json), { status: res.status });
    }
    const key = canonical(variables);
    const match = (e: Exchange) => e.op === op && canonical(e.variables) === key;
    let i = entries.findIndex((e, j) => !used.has(j) && match(e));
    if (i === -1) i = entries.findLastIndex(match);
    if (i === -1) throw new Error(`No recorded Shopify fixture for ${op} ${key}`);
    used.add(i);
    const e = entries[i]!;
    return new Response(JSON.stringify(e.response), { status: e.status ?? 200 });
  };
  const save = () => {
    if (RECORD && entries.length > 0) writeFileSync(path, JSON.stringify(entries, null, 1) + "\n");
  };
  return { fetch, calls, save };
}

/** Static responses by operation name (docs-shaped payloads). */
function staticFetch(responses: Record<string, unknown>, calls: Call[] = []): Fetch {
  return async (input, init) => {
    const body = JSON.parse(String(init!.body));
    const op = operationName(body.query)!;
    calls.push({
      url: String(input),
      method: init!.method,
      headers: { ...(init!.headers as Record<string, string>) },
      op,
      query: body.query,
      variables: body.variables ?? {},
    });
    if (!(op in responses)) throw new Error(`No docs fixture for ${op}`);
    return new Response(JSON.stringify(responses[op]), { status: 200 });
  };
}

const docs: Record<string, any> = JSON.parse(readFileSync(join(FIXTURES, "docs.json"), "utf8"));

const live = tape("live");
const conformanceTape = tape("conformance");
afterAll(() => {
  live.save();
  conformanceTape.save();
});

const make = (o: Partial<ShopifyAdapterOptions> = {}) =>
  shopifyAdapter({ storeDomain: STORE, fetch: live.fetch, ...o });

// ---------------------------------------------------------------------------
// Live-recorded behaviour (mock.shop)
// ---------------------------------------------------------------------------

describe("shopify adapter: request shape", () => {
  it("POSTs to the versioned endpoint with only content-type (+accept) and no token when tokenless", async () => {
    const adapter = make();
    const before = live.calls.length;
    await adapter.product.get({ slug: "slides" }, ctx);
    const call = live.calls[before]!;
    expect(call.url).toBe(ENDPOINT);
    expect(call.method).toBe("POST");
    expect(Object.keys(call.headers).sort()).toEqual(["accept", "content-type"]);
    expect(call.headers["content-type"]).toBe("application/json");
    expect(call.op).toBe("ProductByHandle");
    expect(call.query).toContain("@inContext(country: $country, language: $language)");
    expect(call.variables).toEqual({
      handle: "slides",
      variantsFirst: 100,
      country: "CA",
      language: "EN",
    });
  });

  it("sends the public token header, or the private token + buyer IP", async () => {
    const calls: Call[] = [];
    const f = staticFetch(
      { PredictiveSearch: { data: { predictiveSearch: { products: [], queries: [] } } } },
      calls,
    );
    await shopifyAdapter({
      storeDomain: "https://shop.example.com/",
      storefrontToken: "pub",
      fetch: f,
    }).catalog.predictive!("x", ctx);
    expect(calls[0]!.url).toBe(
      `https://shop.example.com/api/${SHOPIFY_DEFAULT_API_VERSION}/graphql.json`,
    );
    expect(calls[0]!.headers).toEqual({
      accept: "application/json",
      "content-type": "application/json",
      "X-Shopify-Storefront-Access-Token": "pub",
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const priv = shopifyAdapter({
      storeDomain: "shop.example.com",
      privateToken: "secret",
      buyerIp: () => "203.0.113.7",
      apiVersion: "2026-07",
      fetch: f,
    });
    // The vitest DOM environment defines `window`, so the browser warning fires.
    expect(typeof window === "undefined" || warn.mock.calls.length === 1).toBe(true);
    warn.mockRestore();
    await priv.catalog.predictive!("x", { market: {} });
    expect(calls[1]!.url).toBe("https://shop.example.com/api/2026-07/graphql.json");
    expect(calls[1]!.headers).toEqual({
      accept: "application/json",
      "content-type": "application/json",
      "Shopify-Storefront-Private-Token": "secret",
      "Shopify-Storefront-Buyer-IP": "203.0.113.7",
    });
    // No market → no context variables.
    expect(calls[1]!.variables).toEqual({ query: "x", limit: 10 });
  });

  it("maps BCP 47 languages to Shopify LanguageCode", () => {
    expect(toLanguageCode("en-US")).toBe("EN");
    expect(toLanguageCode("pt-BR")).toBe("PT_BR");
    expect(toLanguageCode("zh_TW")).toBe("ZH_TW");
    expect(toLanguageCode("de")).toBe("DE");
    expect(toLanguageCode(undefined)).toBeUndefined();
  });
});

describe("shopify adapter: products (live fixtures)", () => {
  it("maps a multi-option product with swatches and an encoded-variant matrix", async () => {
    const p = (await make().product.get({ slug: "sweatpants" }, ctx))!;
    expect(p.slug).toBe("sweatpants");
    expect(p.options.map(o => o.name)).toEqual(["Size", "Color"]);
    const green = p.options[1]!.values.find(v => v.label === "Green")!;
    expect(green.swatch).toEqual({ color: "#81a69b" });
    expect(green.id).toMatch(/^gid:\/\/shopify\/ProductOptionValue\//);
    expect(p.variantsComplete).toBe(true);
    expect(p.matrix).toBeDefined();
    const v = p.variants[0]!;
    expect(p.matrix!.exists(v.selection)).toBe(true);
    expect(p.matrix!.available(v.selection)).toBe(v.availability.forSale);
    expect(p.matrix!.exists({ Size: "Small", Color: "Nope" })).toBe(false);
    expect(Object.keys(v.selection).sort()).toEqual(["Color", "Size"]);
    expect(v.price).toEqual({ amount: expect.stringMatching(/^\d+\.\d+$/), currencyCode: "CAD" });
    expect(p.description?.format).toBe("html");
    expect(moneyProblems(p)).toEqual([]);
    expect(p.raw).toBeUndefined();
  });

  it("gets by id with a single price and resolves a variant on the server", async () => {
    const adapter = make();
    const p = (await adapter.product.get({ id: SLIDES }, ctx))!;
    expect(p.id).toBe(SLIDES);
    expect(p.price).toEqual({ kind: "single", price: { amount: "25.0", currencyCode: "CAD" } });
    expect(p.variants.map(v => v.id)).toContain(SLIDES_MEDIUM);
    expect(p.variants[0]!.availability).toMatchObject({ forSale: true });
    const v = await adapter.product.resolveVariant!(SLIDES, { Size: "Medium" }, ctx);
    expect(v?.id).toBe(SLIDES_MEDIUM);
    expect(v?.selection).toEqual({ Size: "Medium" });
    // Non-Shopify ids short-circuit to null without a request.
    expect(await adapter.product.get({ id: "nope" }, ctx)).toBeNull();
  });

  it("returns raw nodes only with includeRaw", async () => {
    const p = (await make({ includeRaw: true }).product.get({ slug: "slides" }, ctx))!;
    expect((p.raw as any).handle).toBe("slides");
    expect((p.variants[0]!.raw as any).id).toBe(p.variants[0]!.id);
  });
});

describe("shopify adapter: catalog (live fixtures)", () => {
  it("pages a collection by cursor with a collection sort and no total", async () => {
    const adapter = make();
    const call = live.calls.length;
    const page = await adapter.catalog.query(
      { collection: "men", first: 3, sort: "price-desc" },
      ctx,
    );
    expect(live.calls[call]!.op).toBe("CollectionProducts");
    expect(live.calls[call]!.variables).toMatchObject({
      handle: "men",
      first: 3,
      sortKey: "PRICE",
      reverse: true,
    });
    expect(page.items).toHaveLength(3);
    expect(page.pageInfo.total).toBeUndefined();
    expect(page.pageInfo.next).toBeTruthy();
    expect(page.items[0]!.price).toBeDefined();
    const next = await adapter.catalog.query(
      { collection: "men", first: 3, sort: "price-desc", cursor: page.pageInfo.next },
      ctx,
    );
    expect(live.calls.at(-1)!.variables.after).toBe(page.pageInfo.next);
    expect(next.items.some(i => page.items.some(j => j.id === i.id))).toBe(false);
  });

  it("uses search(types:[PRODUCT]) for terms and reports totalCount", async () => {
    const page = await make().catalog.query({ term: "shirt", first: 2, sort: "relevance" }, ctx);
    const call = live.calls.at(-1)!;
    expect(call.op).toBe("SearchProducts");
    expect(call.query).toContain("types: [PRODUCT]");
    expect(call.variables).toMatchObject({ query: "shirt", first: 2, sortKey: "RELEVANCE" });
    expect(typeof page.pageInfo.total).toBe("number");
    expect(page.items.length).toBeGreaterThan(0);
  });

  it("lists the root catalog through products() and predicts searches", async () => {
    const adapter = make();
    const page = await adapter.catalog.query({ first: 2, sort: "title-asc" }, ctx);
    expect(live.calls.at(-1)!.op).toBe("AllProducts");
    expect(live.calls.at(-1)!.variables).toMatchObject({ sortKey: "TITLE" });
    expect(page.items).toHaveLength(2);
    expect(page.facets).toEqual([]);
    const pred = await adapter.catalog.predictive!("sh", ctx);
    expect(pred.products.length).toBeGreaterThan(0);
    expect(Array.isArray(pred.queries)).toBe(true);
  });

  it("lists markets from localization.availableCountries", async () => {
    const markets = await make().markets!.list({});
    expect(live.calls.at(-1)!.op).toBe("Localization");
    expect(live.calls.at(-1)!.variables).toEqual({});
    expect(markets).toEqual([
      {
        id: "CA",
        label: "CA",
        market: { country: "CA", currencyCode: "CAD" },
        currency: { code: "CAD", symbol: "$" },
        languages: ["en"],
      },
    ]);
  });

  it("rejects combinations Shopify cannot express", async () => {
    const adapter = make();
    await expect(
      adapter.catalog.query({ collection: "men", term: "x" }, ctx),
    ).rejects.toMatchObject({
      code: "unsupported",
    });
    await expect(
      adapter.catalog.query({ term: "x", sort: "best-selling" }, ctx),
    ).rejects.toMatchObject({
      code: "unsupported",
      field: "sort",
    });
    await expect(
      adapter.catalog.query({ collection: "men", filters: ["not json"] }, ctx),
    ).rejects.toMatchObject({
      code: "invalid-input",
      field: "filters",
    });
  });
});

describe("shopify adapter: cart (live fixtures)", () => {
  it("runs a full cart flow, keeps the key out of the Cart, and maps userErrors", async () => {
    const adapter = make();
    const created = await adapter.cart.create!([{ merchandiseId: SLIDES_SMALL, quantity: 1 }], ctx);
    const ref = created.ref!;
    const cart = created.cart!;
    expect(ref.adapter).toBe("shopify");
    expect(ref.data).toMatch(/^gid:\/\/shopify\/Cart\/[^?]+\?key=.+/);
    expect(cart.publicId).toBe(publicCartId(ref.data));
    expect(cart.publicId).not.toContain("?key=");
    expect(JSON.stringify(cart)).not.toContain(ref.data.split("?key=")[1]);
    expect(live.calls.at(-1)!.variables).toMatchObject({
      input: {
        lines: [{ merchandiseId: SLIDES_SMALL, quantity: 1 }],
        buyerIdentity: { countryCode: "CA" },
      },
      linesFirst: 30,
      country: "CA",
      language: "EN",
    });
    expect(live.calls.at(-1)!.query).not.toContain("checkoutUrl");
    expect(cart).toMatchObject({
      totalQuantity: 1,
      currencyCode: "CAD",
      discountCodes: [],
      giftCards: [],
      buyer: { country: "CA", loggedIn: false },
      totals: {
        merchandiseSubtotal: { amount: "25.0", currencyCode: "CAD" },
        total: { amount: "25.0", currencyCode: "CAD" },
        estimated: false,
        taxIncluded: false,
      },
    });
    expect(cart.totals.tax).toBeUndefined(); // CartCost has no tax amount in 2026-10
    expect(cart.totals.discount).toBeUndefined();
    expect(cart.lines[0]).toMatchObject({
      merchandiseId: SLIDES_SMALL,
      productId: SLIDES,
      title: "Slides",
      variantTitle: "Small",
      quantity: 1,
      selection: { Size: "Small" },
      cost: { unit: { amount: "25.0", currencyCode: "CAD" } },
    });

    // Duplicate merchandise merges into the existing line (lineMerge: "merge").
    let res = await adapter.cart.addLines(ref, [{ merchandiseId: SLIDES_SMALL, quantity: 2 }], ctx);
    expect(res.cart!.lines).toHaveLength(1);
    expect(res.cart!.lines[0]!.quantity).toBe(3);
    const lineId = res.cart!.lines[0]!.id;

    res = await adapter.cart.addLines(
      ref,
      [{ merchandiseId: SLIDES_MEDIUM, quantity: 1, attributes: { gift: "yes" } }],
      ctx,
    );
    expect(live.calls.at(-1)!.variables.lines).toEqual([
      { merchandiseId: SLIDES_MEDIUM, quantity: 1, attributes: [{ key: "gift", value: "yes" }] },
    ]);
    expect(res.cart!.lines.find(l => l.merchandiseId === SLIDES_MEDIUM)?.attributes).toEqual({
      gift: "yes",
    });

    // Quantity 0 removes (zeroQuantity: "removes").
    res = await adapter.cart.updateLines(ref, [{ id: lineId, quantity: 0 }], ctx);
    expect(res.cart!.lines.some(l => l.id === lineId)).toBe(false);

    // Inapplicable discount → data + warning, never a throw; Shopify's cart-targeted warning is not echoed.
    res = await adapter.cart.setDiscountCodes!(ref, ["BOGUS10"], ctx);
    expect(res.cart!.discountCodes).toEqual([{ code: "BOGUS10", applicable: false }]);
    expect(res.warnings).toEqual([
      expect.objectContaining({ code: "discount-not-applicable", discountCode: "BOGUS10" }),
    ]);
    expect(JSON.stringify(res.warnings)).not.toContain("?key=");

    // A later op does not repeat the sticky discount warning.
    const medium = res.cart!.lines.find(l => l.merchandiseId === SLIDES_MEDIUM)!;
    res = await adapter.cart.updateLines(ref, [{ id: medium.id, quantity: 2 }], ctx);
    expect(res.warnings).toEqual([]);

    // Market switch in place; mock.shop only sells in CAD → currency-fallback.
    res = await adapter.cart.setMarket!(ref, { country: "US", currencyCode: "USD" }, ctx);
    expect(live.calls.at(-1)!.variables).toMatchObject({
      buyerIdentity: { countryCode: "US" },
      country: "US",
    });
    expect(res.cart!.buyer?.country).toBe("US");
    expect(res.warnings).toContainEqual(expect.objectContaining({ code: "currency-fallback" }));

    // Unknown line → invalid-input with the line id and field path.
    const bogusLine = "gid://shopify/CartLine/999";
    const err = await adapter.cart
      .updateLines(ref, [{ id: bogusLine, quantity: 1 }], ctx)
      .catch(e => e);
    expect(err).toBeInstanceOf(CommerceError);
    expect(err).toMatchObject({
      code: "invalid-input",
      field: "lines.0.id",
      lineId: bogusLine,
      engineCode: "INVALID",
    });

    // Checkout URL is fetched at click time only.
    const handoff = await adapter.cart.checkout(ref, ctx);
    expect(live.calls.at(-1)!.op).toBe("CartCheckoutUrl");
    expect(handoff).toEqual({ kind: "redirect", url: expect.stringMatching(/^https:\/\//) });

    // Raw cart never carries the key.
    const raw = await make({ includeRaw: true }).cart.get(ref, ctx);
    expect((raw.cart!.raw as any).id).toBe(cart.publicId);
    expect(JSON.stringify(raw.cart)).not.toContain("?key=");

    res = await adapter.cart.removeLines(ref, [medium.id], ctx);
    expect(res.cart!.lines).toEqual([]);
    expect(res.cart!.totalQuantity).toBe(0);
  });

  it("treats a missing cart as gone: get → null, mutations → cart-gone", async () => {
    const adapter = make();
    const gone: CartRef = {
      adapter: "shopify",
      v: 1,
      data: "gid://shopify/Cart/c1-doesnotexist?key=zzz",
    };
    expect(await adapter.cart.get(gone, ctx)).toEqual({ cart: null, ref: null, warnings: [] });
    const err = await adapter.cart
      .removeLines(gone, ["gid://shopify/CartLine/1"], ctx)
      .catch(e => e);
    expect(isCommerceError(err, "cart-gone")).toBe(true);
    expect(err.field).toBe("cartId");
  });

  it("rejects foreign refs and unsupported line input without a request", async () => {
    const adapter = make();
    const n = live.calls.length;
    await expect(
      adapter.cart.get({ adapter: "medusa", v: 1, data: "cart_1" }, ctx),
    ).rejects.toMatchObject({
      code: "invalid-input",
    });
    await expect(
      adapter.cart.create!(
        [{ merchandiseId: SLIDES_SMALL, quantity: 1, customizations: { x: "y" } }],
        ctx,
      ),
    ).rejects.toMatchObject({ code: "unsupported" });
    await expect(
      adapter.cart.setDiscountCodes!(
        { adapter: "shopify", v: 1, data: "gid://shopify/Cart/x?key=y" },
        Array.from({ length: 251 }, (_, i) => `C${i}`),
        ctx,
      ),
    ).rejects.toMatchObject({ code: "invalid-input" });
    expect(live.calls.length).toBe(n);
  });
});

// ---------------------------------------------------------------------------
// Docs-shaped payloads mock.shop cannot produce
// ---------------------------------------------------------------------------

describe("shopify adapter: docs fixtures", () => {
  const ref: CartRef = { adapter: "shopify", v: 1, data: docs.cartId };

  it("maps Search & Discovery filters to facets with re-submittable input tokens", async () => {
    const calls: Call[] = [];
    const adapter = shopifyAdapter({ storeDomain: STORE, fetch: staticFetch(docs.filters, calls) });
    const token = '{"variantOption":{"name":"color","value":"blue"}}';
    const page = await adapter.catalog.query(
      {
        collection: "shoes",
        filters: [token, '{"available":true}'],
        price: { min: "25", max: "50.5" },
      },
      ctx,
    );
    expect(calls[0]!.variables.filters).toEqual([
      { variantOption: { name: "color", value: "blue" } },
      { available: true },
      { price: { min: 25, max: 50.5 } },
    ]);
    const [availability, color, price] = page.facets;
    expect(availability).toMatchObject({
      id: "filter.v.availability",
      type: "boolean",
      multi: false,
    });
    expect(availability!.values[0]).toEqual({
      token: '{"available":true}',
      label: "In stock",
      count: 5,
      selected: true,
    });
    expect(color).toMatchObject({ type: "list", multi: true });
    expect(color!.values.map(v => [v.token, v.selected])).toEqual([
      [token, true],
      ['{"variantOption":{"name":"color","value":"red"}}', false],
    ]);
    expect(color!.values[0]!.swatch).toEqual({ color: "#0000ff" });
    expect(price).toMatchObject({ type: "range", range: { min: "0", max: "120.5" } });
    expect(page.pageInfo).toEqual({ end: "exhausted" });
  });

  it("goes through search() for filters without a collection", async () => {
    const calls: Call[] = [];
    const adapter = shopifyAdapter({ storeDomain: STORE, fetch: staticFetch(docs.filters, calls) });
    const page = await adapter.catalog.query({ filters: ['{"available":true}'] }, ctx);
    expect(calls[0]!.op).toBe("SearchProducts");
    expect(calls[0]!.variables).toMatchObject({ query: "", productFilters: [{ available: true }] });
    expect(page.pageInfo.total).toBe(1);
  });

  it("maps stock warnings to the line without leaking cart-targeted warning targets", async () => {
    const adapter = shopifyAdapter({ storeDomain: STORE, fetch: staticFetch(docs.stock) });
    const res = await adapter.cart.updateLines(ref, [{ id: docs.lineId, quantity: 10 }], ctx);
    expect(res.warnings).toEqual([
      {
        code: "quantity-adjusted",
        message: "The merchandise does not have enough stock.",
        lineId: docs.lineId,
        actual: 4,
      },
      { code: "payments-gift-cards-unavailable", message: "Gift cards are not available." },
    ]);
    expect(JSON.stringify([res.cart, res.warnings])).not.toContain("key=");
    expect(res.ref!.data).toBe(docs.cartId);
    // lines.pageInfo.hasNextPage → explicit truncation warning on reads.
    const got = await adapter.cart.get(ref, ctx);
    expect(got.warnings).toContainEqual(expect.objectContaining({ code: "lines-truncated" }));
  });

  it("maps componentizable (bundle) lines to components", async () => {
    const adapter = shopifyAdapter({ storeDomain: STORE, fetch: staticFetch(docs.bundle) });
    const { cart } = await adapter.cart.get(ref, ctx);
    const bundle = cart!.lines[0]!;
    expect(bundle.components).toHaveLength(2);
    expect(bundle.components![0]).toMatchObject({
      parentLineId: bundle.id,
      quantity: 1,
      title: "Board",
    });
    expect(cart!.totals.estimated).toBe(true);
    expect(cart!.giftCards).toEqual([
      {
        id: "gid://shopify/AppliedGiftCard/1",
        lastChars: "x9yz",
        applied: { amount: "10.0", currencyCode: "USD" },
        balance: { amount: "40.0", currencyCode: "USD" },
      },
    ]);
    expect(cart!.buyer).toEqual({ email: "a@example.com", country: "US", loggedIn: true });
    expect(cart!.note).toBe("Leave at door");
    expect(moneyProblems(cart)).toEqual([]);
  });

  it("maps userErrors quantity limits and top-level GraphQL errors", async () => {
    const adapter = shopifyAdapter({ storeDomain: STORE, fetch: staticFetch(docs.errors) });
    await expect(
      adapter.cart.addLines(ref, [{ merchandiseId: SLIDES_SMALL, quantity: 1000 }], ctx),
    ).rejects.toMatchObject({
      code: "invalid-input",
      engineCode: "MAXIMUM_EXCEEDED",
      field: "lines.0.quantity",
    });
    const throttled = await adapter.product.get({ slug: "x" }, ctx).catch(e => e);
    expect(throttled).toMatchObject({ code: "throttled", retryable: true });
    const transport = await adapter.catalog.predictive!("x", ctx).catch(e => e);
    expect(transport).toMatchObject({ code: "transport" });
  });
});

// ---------------------------------------------------------------------------
// Conformance (recorded live from mock.shop)
// ---------------------------------------------------------------------------

describe("shopify capabilities", () => {
  it("match the implemented operations", () => {
    expect(checkCapabilities(make())).toEqual([]);
  });

  it("validates storeDomain, apiVersion, and numeric price bounds", async () => {
    expect(() => shopifyAdapter({ storeDomain: "http://mock.shop" })).toThrow();
    expect(() => shopifyAdapter({ storeDomain: "mock.shop/evil" })).toThrow();
    expect(() => shopifyAdapter({ storeDomain: STORE, apiVersion: "../admin" })).toThrow();
    const a = make();
    await expect(a.catalog.query({ price: { min: "not-a-number" } }, ctx)).rejects.toMatchObject({
      code: "invalid-input",
      field: "price",
    });
  });
});

runAdapterConformance(
  "shopify (mock.shop replay)",
  () => shopifyAdapter({ storeDomain: STORE, fetch: conformanceTape.fetch }),
  {
    market: MARKET,
    merchandiseIds: [SLIDES_SMALL, SLIDES_MEDIUM],
    product: { slug: "slides", id: SLIDES },
    unknownProduct: {
      slug: "conformance-missing-product",
      id: "gid://shopify/Product/999999999999999",
    },
    discountCodes: { invalid: "BOGUS10" },
    collection: "men",
    searchTerm: "shirt",
    pageSize: 2,
  },
  { describe, it, expect },
);
