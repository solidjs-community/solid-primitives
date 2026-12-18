import { describe, expect, it } from "vitest";
import {
  makeMemoryAdapter,
  moneyProblems,
  runAdapterConformance,
  type ConformanceFixtures,
} from "../src/testing/index.ts";

const fixtures: ConformanceFixtures = {
  market: { country: "US", currencyCode: "USD" },
  merchandiseIds: ["var_classic_tee_s_black", "var_cap_red"],
  product: { slug: "classic-tee", id: "prod_classic_tee" },
  discountCodes: { valid: "SAVE10", invalid: "EXPIRED" },
  collection: "all",
  pageSize: 2,
};

// Shopify-like defaults: cursor pagination, replace discounts, redirect checkout, ref identity.
runAdapterConformance("memory (shopify-like)", () => makeMemoryAdapter(), fixtures, {
  describe,
  it,
  expect,
});

// Medusa/Vendure-like: offset pagination, incremental max-1 discounts, rejects qty 0, session identity,
// lazy creation, versioned, app checkout, no facets, replace market switch, silent engine.
runAdapterConformance(
  "memory (vendure-like)",
  () =>
    makeMemoryAdapter({
      reportsWarnings: false,
      capabilities: {
        cart: {
          identity: "session",
          createEmpty: false,
          discounts: { mode: "incremental", max: 1 },
          giftCards: false,
          lineMerge: "separate",
          zeroQuantity: "rejects",
          concurrency: "versioned",
          marketSwitch: "replace",
          checkout: "app",
        },
        product: { lookupBy: ["slug"] },
        catalog: {
          pagination: "offset",
          total: "exact",
          facets: "none",
          facetCounts: false,
          sorts: [
            { id: "relevance", label: "Relevance", contexts: ["search"] },
            { id: "title-asc", label: "Name", contexts: ["collection"] },
          ],
          predictive: false,
        },
        markets: "fixed",
        customer: {
          login: ["credentials"],
          register: true,
          cartAssociation: "merge-on-login",
          requiresServer: false,
        },
        wishlist: false,
      },
    }),
  { ...fixtures, collection: "apparel", searchTerm: "e" },
  { describe, it, expect },
);

// Commercetools-like: versioned ref identity, session checkout, capped offsets.
runAdapterConformance(
  "memory (commercetools-like)",
  () =>
    makeMemoryAdapter({
      capabilities: {
        cart: { concurrency: "versioned", checkout: "session", lineMerge: "unknown" },
        product: { lookupBy: ["id"], variantResolution: "server" },
        catalog: { pagination: "offset", maxOffset: 4, facets: "declared" },
        customer: false,
        wishlist: "customer-only",
      },
    }),
  fixtures,
  { describe, it, expect },
);

describe("memory adapter specifics", () => {
  const ctx = { market: { country: "US", currencyCode: "USD" } };

  it("moneyProblems flags floats and lower-case currencies", () => {
    expect(moneyProblems({ a: { amount: "1.00", currencyCode: "USD" } })).toEqual([]);
    expect(moneyProblems({ a: { amount: 1, currencyCode: "usd" } })).toHaveLength(2);
  });

  it("catalog: facets from options, filters, sorts, price range and offset caps", async () => {
    const a = makeMemoryAdapter({
      capabilities: { catalog: { pagination: "offset", maxOffset: 4 } },
    });
    const all = await a.catalog.query({ first: 2 }, ctx);
    expect(all.pageInfo).toMatchObject({ next: "o:2", total: 6, page: 1 });
    expect(all.facets.map(f => f.label)).toEqual(["Size", "Color", "In stock"]);
    const p2 = await a.catalog.query({ first: 2, cursor: "o:2" }, ctx);
    expect(p2.pageInfo).toMatchObject({ prev: "o:0", page: 2, end: "engine-cap" });
    expect(p2.pageInfo.next).toBeUndefined();

    const red = await a.catalog.query({ filters: ["option:Color:Red"] }, ctx);
    expect(red.items.map(i => i.slug)).toEqual(["cap"]);
    const inStock = await a.catalog.query({ filters: ["available"] }, ctx);
    expect(inStock.items.some(i => i.slug === "discontinued-mug")).toBe(false);
    const cheap = await a.catalog.query({ sort: "price-asc", price: { max: "15.00" } }, ctx);
    expect(cheap.items.map(i => i.slug)).toEqual(["socks", "discontinued-mug", "tote-bag"]);
    await expect(a.catalog.query({ sort: "bogus" }, ctx)).rejects.toMatchObject({
      code: "invalid-input",
    });
    const socks = cheap.items[0]!;
    expect(socks.price).toEqual({
      kind: "range",
      min: { amount: "8.50", currencyCode: "USD" },
      max: { amount: "9.50", currencyCode: "USD" },
    });
  });

  it("prices and cart totals convert per market with exact minor units", async () => {
    const a = makeMemoryAdapter();
    const tee = await a.product.get({ slug: "classic-tee" }, { market: { currencyCode: "CAD" } });
    expect(tee!.variants[0]!.price).toEqual({ amount: "33.75", currencyCode: "CAD" });
    const r = await a.cart.create!([{ merchandiseId: "var_socks_m", quantity: 3 }], {
      market: { currencyCode: "EUR" },
    });
    // 8.50 USD → 7.82 EUR; × 3 = 23.46
    expect(r.cart!.totals.merchandiseSubtotal).toEqual({ amount: "23.46", currencyCode: "EUR" });
    const d = await a.cart.setDiscountCodes!(r.ref!, ["SAVE10"], {
      market: { currencyCode: "EUR" },
    });
    expect(d.cart!.totals.discount).toEqual({ amount: "2.34", currencyCode: "EUR" });
    expect(d.cart!.totals.total).toEqual({ amount: "21.12", currencyCode: "EUR" });
  });

  it("customers: register, login, get, logout via ctx.session; wishlist per customer", async () => {
    const a = makeMemoryAdapter();
    const m = new Map<string, string>();
    const session = {
      get: (k: string) => m.get(k),
      set: (k: string, v?: string) => void (v === undefined ? m.delete(k) : m.set(k, v)),
    };
    const c = { market: {}, session };
    expect(await a.customer!.get(c)).toBeNull();
    await expect(
      a.customer!.login({ kind: "credentials", email: "demo@example.com", password: "x" }, c),
    ).rejects.toMatchObject({
      code: "unauthenticated",
    });
    const step = await a.customer!.register!(
      { email: "new@example.com", password: "pw", firstName: "N" },
      c,
    );
    expect(step).toMatchObject({
      kind: "done",
      customer: { email: "new@example.com", firstName: "N" },
    });
    expect(JSON.stringify(step)).not.toContain(m.get("memory.customer")!);
    await a.wishlist!.add({ productId: "prod_cap", addedAt: 1 }, c);
    expect(await a.wishlist!.list(c)).toHaveLength(1);
    await a.customer!.logout(c);
    expect(await a.customer!.get(c)).toBeNull();
    expect(await a.wishlist!.list(c)).toEqual([]);
    const merged = await a.wishlist!.merge!([{ productId: "prod_hoodie", addedAt: 2 }], c);
    expect(merged).toHaveLength(1);
    expect(await a.markets!.list({})).toHaveLength(4);
  });
});
