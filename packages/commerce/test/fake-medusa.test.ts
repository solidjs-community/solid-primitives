import { describe, expect, it } from "vitest";
import { medusaAdapter } from "../src/adapters/medusa/index.ts";
import { runAdapterConformance } from "../src/testing/index.ts";
import { isCommerceError } from "../src/errors.ts";
import { FAKE_MEDUSA_URL, makeFakeMedusaFetch } from "../stories/fake-medusa.ts";

// The stories drive the real Medusa adapter through this fake Store API, so it must keep
// answering the routes, fields and shapes the adapter reads.

const make = () =>
  medusaAdapter({
    baseUrl: FAKE_MEDUSA_URL,
    publishableKey: "pk_demo",
    fetch: makeFakeMedusaFetch({ latency: 0 }),
  });

const US = { country: "US" };
const TEE_M = "variant_prod_classic_tee_black_m";
const SHIRT_M = "variant_prod_oxford_shirt_blue_m";

runAdapterConformance(
  "medusa (fake Store API)",
  make,
  {
    market: US,
    merchandiseIds: [TEE_M, SHIRT_M],
    product: { slug: "classic-tee", id: "prod_classic_tee" },
    discountCodes: { valid: "WELCOME10", invalid: "NOPE" },
    collection: "tops",
  },
  { describe, it, expect },
);

describe("medusa adapter against the fake Store API", () => {
  it("lists regions as markets", async () => {
    const markets = await make().markets!.list({});
    expect(markets.map(m => m.id)).toEqual(["reg_us:US", "reg_eu:DE", "reg_eu:FR"]);
    expect(markets[1]!.market).toEqual({ country: "DE", currencyCode: "EUR", channel: "reg_eu" });
  });

  it("prices products in the market's region", async () => {
    const adapter = make();
    const us = await adapter.product.get({ slug: "classic-tee" }, { market: US });
    const de = await adapter.product.get({ slug: "classic-tee" }, { market: { country: "DE" } });
    expect(us!.price).toEqual({ kind: "single", price: { amount: "25", currencyCode: "USD" } });
    expect(de!.price).toEqual({ kind: "single", price: { amount: "23", currencyCode: "EUR" } });
    expect(us!.options.map(o => o.name)).toEqual(["Color", "Size"]);
    expect(us!.description).toEqual({
      format: "text",
      value: "The classic tee, demo product #1.",
    });
    const sold = us!.variants.find(v => v.selection.Color === "White" && v.selection.Size === "S");
    expect(sold!.availability.forSale).toBe(false);
  });

  it("scopes the catalog by collection handle, category token and dimensions", async () => {
    const adapter = make();
    const ctx = { market: US };
    const tops = await adapter.catalog.query({ collection: "tops" }, ctx);
    const bottoms = await adapter.catalog.query({ collection: "bottoms" }, ctx);
    expect(tops.items.map(i => i.slug)).toEqual([
      "classic-tee",
      "oxford-shirt",
      "rain-jacket",
      "wool-beanie",
    ]);
    expect(bottoms.items.map(i => i.slug)).toEqual(["chino-pants", "denim-shorts"]);
    expect((await adapter.catalog.query({ collection: "nope" }, ctx)).items).toEqual([]);

    const dims = await adapter.catalog.dimensions!(ctx);
    expect(dims.map(d => d.id)).toEqual(["category", "collection"]);
    const pants = await adapter.catalog.query({ filters: ["category:pcat_pants"] }, ctx);
    expect(pants.items.map(i => i.slug)).toEqual(["chino-pants", "denim-shorts"]);

    const sorted = await adapter.catalog.query({ sort: "title-desc", first: 2 }, ctx);
    expect(sorted.items.map(i => i.title)).toEqual(["Wool Beanie", "Rain Jacket"]);
    expect(sorted.pageInfo.total).toBe(6);
    expect(sorted.pageInfo.next).toBeDefined();

    const search = await adapter.catalog.query({ term: "shirt" }, ctx);
    expect(search.items.map(i => i.slug)).toEqual(["oxford-shirt"]);
  });

  it("runs a cart through lines, promotions, a region switch and checkout", async () => {
    const adapter = make();
    const ctx = { market: US };
    let res = await adapter.cart.create!([{ merchandiseId: TEE_M, quantity: 2 }], ctx);
    expect(res.cart!.totals.total).toEqual({ amount: "50", currencyCode: "USD" });
    expect(res.cart!.lines[0]!.selection).toEqual({ Color: "Black", Size: "M" });
    expect(res.cart!.lines[0]!.title).toBe("Classic Tee");
    const ref = res.ref!;
    expect(JSON.stringify(res.cart)).not.toContain(ref.data);

    res = await adapter.cart.addDiscountCode!(ref, "WELCOME10", ctx);
    expect(res.cart!.discountCodes).toEqual([{ code: "WELCOME10", applicable: true }]);
    expect(res.cart!.totals.discount).toEqual({ amount: "5", currencyCode: "USD" });
    expect(res.cart!.totals.total).toEqual({ amount: "45", currencyCode: "USD" });

    res = await adapter.cart.removeDiscountCode!(ref, "WELCOME10", ctx);
    expect(res.cart!.discountCodes).toEqual([]);

    res = await adapter.cart.setMarket!(ref, { country: "FR" }, ctx);
    expect(res.cart!.currencyCode).toBe("EUR");
    expect(res.cart!.totals.total).toEqual({ amount: "46", currencyCode: "EUR" });

    const line = res.cart!.lines[0]!;
    await expect(
      adapter.cart.updateLines(ref, [{ id: line.id, quantity: 99 }], ctx),
    ).rejects.toSatisfy(e => isCommerceError(e, "out-of-stock"));

    expect(await adapter.cart.checkout(ref, ctx)).toEqual({ kind: "app" });
  });

  it("logs a seeded customer in and attaches the cart", async () => {
    const adapter = make();
    const ctx = { market: US };
    await expect(
      adapter.customer!.login(
        { kind: "credentials", email: "demo@example.com", password: "nope" },
        ctx,
      ),
    ).rejects.toSatisfy(e => isCommerceError(e, "unauthenticated"));
    const step = await adapter.customer!.login(
      { kind: "credentials", email: "demo@example.com", password: "password" },
      ctx,
    );
    expect(step).toEqual({
      kind: "done",
      customer: {
        id: "cus_demo",
        email: "demo@example.com",
        firstName: "Demo",
        lastName: "Shopper",
      },
    });
    const created = await adapter.cart.create!([{ merchandiseId: TEE_M, quantity: 1 }], ctx);
    const attached = await adapter.cart.attachCustomer!(created.ref!, ctx);
    expect(attached.cart!.buyer).toEqual({ loggedIn: true, email: "demo@example.com" });
    await adapter.customer!.logout(ctx);
    expect(await adapter.customer!.get(ctx)).toBeNull();
  });

  it("requires the publishable key", async () => {
    const adapter = medusaAdapter({
      baseUrl: FAKE_MEDUSA_URL,
      publishableKey: "",
      fetch: makeFakeMedusaFetch({ latency: 0 }),
    });
    await expect(adapter.product.get({ slug: "classic-tee" }, { market: US })).rejects.toSatisfy(
      e => isCommerceError(e, "invalid-input"),
    );
  });
});
