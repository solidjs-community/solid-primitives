import { describe, expect, it } from "vitest";
import { createComponent, Loading } from "solid-js";
import { isServer, renderToStream } from "@solidjs/web";
import {
  CommerceError,
  createCatalog,
  createCommerce,
  createPredictiveSearch,
  createProduct,
  createVariantSelection,
  formatMoney,
  isCommerceError,
  toMoney,
  type CartRef,
  type CartRefStorage,
} from "../src/index.ts";
import { makeMemoryAdapter } from "../src/testing/index.ts";
// Adapter modules must be importable on the server without touching browser globals.
import * as shopify from "../src/adapters/shopify/index.ts";
import * as medusa from "../src/adapters/medusa/index.ts";

const MARKET = { country: "US", language: "en", currencyCode: "USD" };

const render = (code: () => any): Promise<string> =>
  renderToStream(code) as unknown as Promise<string>;

/** `<Loading>` around a text node, between markers {@link parseJson} looks for. */
const loading = (text: () => string) =>
  createComponent(Loading, {
    fallback: "loading",
    get children() {
      return ["JSON_START", text as any, "JSON_END"];
    },
  });

/** The JSON rendered by {@link loading} (HTML-unescaped). */
function parseJson(html: string): any {
  const m = /JSON_START(.*?)JSON_END/s.exec(html);
  if (!m) throw new Error(`no JSON in: ${html}`);
  const text = m[1]!
    .replace(/<!--.*?-->/gs, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
  return JSON.parse(text);
}

/** Stand-in for a cookie storage reading the request's `Cookie` header. */
function requestCookieStorage(ref: CartRef): CartRefStorage & { writes: number } {
  const s = {
    writes: 0,
    get: () => ref,
    set: () => {
      s.writes++;
    },
  };
  return s;
}

/** A memory cart whose ref carries a recognizable secret. */
async function seededCart() {
  const adapter = makeMemoryAdapter();
  const created = await adapter.cart.create!([{ merchandiseId: "var_cap_red", quantity: 2 }], {
    market: MARKET,
  });
  const cart = adapter.state.onlyCart()!;
  cart.secret = "SECRET";
  const ref: CartRef = { ...created.ref!, data: `${cart.id}?key=SECRET` };
  return { adapter, ref };
}

async function expectUnsupported(p: Promise<unknown> | (() => unknown)) {
  let error: unknown;
  try {
    await (typeof p === "function" ? p() : p);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(CommerceError);
  expect(isCommerceError(error, "unsupported")).toBe(true);
}

describe("commerce on the server", () => {
  it("runs in the server build", () => {
    expect(isServer).toBe(true);
  });

  it("adapter modules are SSR-import-safe", () => {
    expect(typeof shopify.shopifyAdapter).toBe("function");
    expect(typeof medusa.medusaAdapter).toBe("function");
    const s = shopify.shopifyAdapter({ storeDomain: "example.myshopify.com" });
    expect(s.name).toBe("shopify");
    const m = medusa.medusaAdapter({ baseUrl: "https://medusa.test", publishableKey: "pk" });
    expect(m.name).toBe("medusa");
  });

  it("money helpers work without a DOM", () => {
    expect(
      formatMoney(toMoney({ decimal: "19.9", currencyCode: "usd" }), { locale: "en-US" }),
    ).toBe("$19.90");
  });

  it("loads the cart from the request cookie and never serializes the secret", async () => {
    const { adapter, ref } = await seededCart();
    const html = await render(() => {
      const commerce = createCommerce({
        adapter,
        market: MARKET,
        cartRefStorage: requestCookieStorage(ref),
        marketCookie: false,
      });
      return loading(() =>
        JSON.stringify({
          cart: commerce.cart.cart(),
          totals: commerce.cart.totals(),
          count: commerce.cart.count(),
        }),
      );
    });
    const data = parseJson(html);
    expect(data.cart.lines).toHaveLength(1);
    expect(data.cart.lines[0].quantity).toBe(2);
    expect(data.totals.total.amount).toBe("40.00");
    expect(data.count).toBe(2);
    // Neither the rendered markup nor the serialized hydration payload carries the credential.
    expect(html).not.toContain("SECRET");
    expect(html).not.toContain("?key=");
  });

  it("renders a null cart when no ref is readable on the server", async () => {
    const adapter = makeMemoryAdapter();
    const html = await render(() => {
      const commerce = createCommerce({
        adapter,
        market: MARKET,
        cartRefStorage: { get: () => null, set: () => {} },
        marketCookie: false,
      });
      return loading(() => JSON.stringify({ cart: commerce.cart.cart() }));
    });
    expect(parseJson(html)).toEqual({ cart: null });
    expect(adapter.state.count("cart.get")).toBe(0);
  });

  it("rejects cart actions, checkout and market switches on the server", async () => {
    const { adapter, ref } = await seededCart();
    const storage = requestCookieStorage(ref);
    const commerce = createCommerce({
      adapter,
      market: MARKET,
      cartRefStorage: storage,
      marketCookie: false,
    });
    try {
      const before = adapter.state.calls.length;
      await expectUnsupported(commerce.cart.add({ merchandiseId: "var_cap_blue", quantity: 1 }));
      await expectUnsupported(commerce.cart.updateQuantity("line", 3));
      await expectUnsupported(commerce.cart.remove("line"));
      await expectUnsupported(commerce.cart.applyDiscount("SAVE10"));
      await expectUnsupported(commerce.cart.checkout());
      await expectUnsupported(() => commerce.switchMarket({ country: "CA" }));
      // Nothing reached the engine and the stored ref was never rewritten.
      expect(adapter.state.calls.slice(before).filter(c => c.op !== "cart.get")).toEqual([]);
      expect(storage.writes).toBe(0);
    } finally {
      commerce.dispose();
    }
  });

  it("serves product, variant selection and catalog data without secrets", async () => {
    const { adapter, ref } = await seededCart();
    const html = await render(() => {
      const commerce = createCommerce({
        adapter,
        market: MARKET,
        cartRefStorage: requestCookieStorage(ref),
        marketCookie: false,
      });
      const product = createProduct(() => ({ slug: "classic-tee" }), { commerce });
      const selection = createVariantSelection(product, { commerce });
      const catalog = createCatalog(() => ({ collection: "apparel" }), { commerce });
      return loading(() =>
        JSON.stringify({
          product: product(),
          options: selection.options(),
          page: catalog.page(),
          cart: commerce.cart.cart(),
        }),
      );
    });
    const data = parseJson(html);
    expect(data.product.title).toBe("Classic Tee");
    expect(data.options.map((o: { name: string }) => o.name)).toEqual(["Size", "Color"]);
    expect(data.page.items.length).toBeGreaterThan(0);
    expect(data.cart.lines).toHaveLength(1);
    expect(html).not.toContain("SECRET");
  });

  it("predictive search renders the empty result on the server", async () => {
    const adapter = makeMemoryAdapter();
    const html = await render(() => {
      const results = createPredictiveSearch(() => "tee", {
        adapter,
        market: MARKET,
        debounce: 0,
      });
      return loading(() => JSON.stringify(results()));
    });
    expect(parseJson(html)).toEqual({ products: [], queries: [] });
    expect(adapter.state.count("catalog.predictive")).toBe(0);
    expect(adapter.state.count("catalog.query")).toBe(0);
  });
});
