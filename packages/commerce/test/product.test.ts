import { afterEach, describe, expect, it } from "vitest";
import { createRoot, createSignal, flush, untrack } from "solid-js";
import { createProduct, createVariantSelection } from "../src/product/create.ts";
import {
  makeMemoryAdapter,
  sampleProducts,
  type MemoryAdapterOptions,
} from "../src/testing/index.ts";
import type { CommerceAdapter } from "../src/adapter.ts";
import type { Market, Product, ProductLookup, Selection } from "../src/types.ts";

const US: Market = { country: "US", currencyCode: "USD" };
const CA: Market = { country: "CA", currencyCode: "CAD" };

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
  flush();
  history.replaceState(null, "", "/");
});

function root<T>(fn: () => T): T {
  return createRoot(dispose => {
    disposers.push(dispose);
    return fn();
  });
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function settle(ms = 0) {
  if (ms) await sleep(ms);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  flush();
}
/** Untracked read that reports "not ready" instead of throwing. */
function peek<T>(read: () => T): { ok: true; value: T } | { ok: false } {
  try {
    return { ok: true, value: untrack(read) };
  } catch {
    return { ok: false };
  }
}
async function waitFor(pred: () => boolean, timeout = 1000) {
  const end = Date.now() + timeout;
  for (;;) {
    let ok = false;
    try {
      ok = untrack(pred);
    } catch {}
    if (ok) return;
    if (Date.now() > end) throw new Error("waitFor timed out");
    await settle(2);
  }
}

function setup(o: MemoryAdapterOptions = {}) {
  const adapter = makeMemoryAdapter({ latency: 2, ...o });
  return { adapter, state: adapter.state };
}

describe("createProduct", () => {
  it("loads by slug and re-keys on lookup and market changes only", async () => {
    const { adapter, state } = setup();
    const [lookup, setLookup] = createSignal<ProductLookup | undefined>({ slug: "classic-tee" });
    const [market, setMarket] = createSignal<Market>(US);
    const product = root(() => createProduct(lookup, { adapter, market }));
    await waitFor(() => product()?.id === "prod_classic_tee");
    expect(product()!.variants[0]!.price!.currencyCode).toBe("USD");
    expect(state.count("product.get")).toBe(1);

    // Same identity, new object: no refetch.
    setLookup({ slug: "classic-tee" });
    await settle(10);
    expect(state.count("product.get")).toBe(1);

    setMarket(CA);
    await waitFor(() => product()!.variants[0]!.price!.currencyCode === "CAD");
    expect(state.count("product.get")).toBe(2);

    setLookup({ id: "prod_cap" });
    await waitFor(() => product()?.id === "prod_cap");

    setLookup(undefined);
    await waitFor(() => product() === null);
    expect(state.count("product.get")).toBe(3);
  });

  it("resolves null for an unknown product", async () => {
    const { adapter } = setup();
    const product = root(() => createProduct(() => ({ slug: "nope" }), { adapter }));
    await settle(10);
    expect(peek(product)).toEqual({ ok: true, value: null });
  });

  it("reads the adapter and market from a commerce instance", async () => {
    const { adapter } = setup();
    const [market] = createSignal<Market>(CA);
    const product = root(() =>
      createProduct(() => ({ slug: "cap" }), { commerce: { adapter, market } }),
    );
    await waitFor(() => product()?.variants[0]!.price!.currencyCode === "CAD");
  });

  it("throws a descriptive error with no adapter and no provider", () => {
    expect(() => root(() => createProduct(() => ({ slug: "cap" })))).toThrow(/CommerceProvider/);
  });
});

describe("createVariantSelection", () => {
  it("starts from the default selection and resolves the variant", async () => {
    const { adapter } = setup();
    const r = root(() => {
      const product = createProduct(() => ({ slug: "classic-tee" }), { adapter });
      return { product, sel: createVariantSelection(product) };
    });
    await waitFor(() => r.sel.variant() !== undefined);
    expect(r.sel.selected()).toEqual({ Size: "S", Color: "Black" });
    expect(r.sel.variant()!.id).toBe("var_classic_tee_s_black");
    expect(r.sel.price()).toEqual({ amount: "25.00", currencyCode: "USD" });
    expect(r.sel.availability()!.forSale).toBe(true);
    expect(r.sel.canAddToCart()).toBe(true);

    r.sel.select("Size", "M");
    flush();
    expect(r.sel.selected()).toEqual({ Size: "M", Color: "Black" });
    expect(r.sel.variant()!.id).toBe("var_classic_tee_m_black");
  });

  it("two selects before a flush both land", async () => {
    const { adapter } = setup();
    const r = root(() => {
      const product = createProduct(() => ({ slug: "classic-tee" }), { adapter });
      return createVariantSelection(product);
    });
    await waitFor(() => r.variant() !== undefined);
    r.select("Size", "L");
    r.select("Color", "White");
    flush();
    expect(r.selected()).toEqual({ Size: "L", Color: "White" });
  });

  it("flags unavailable options and blocks add-to-cart", async () => {
    const { adapter } = setup();
    const r = root(() => {
      const product = createProduct(() => ({ slug: "classic-tee" }), { adapter });
      return createVariantSelection(product);
    });
    await waitFor(() => r.variant() !== undefined);
    r.select("Size", "L");
    flush();
    const color = r.options().find(o => o.name === "Color")!;
    const white = color.values.find(v => v.value.label === "White")!;
    expect(white).toMatchObject({ exists: true, available: false, selected: false });
    expect(color.values.find(v => v.value.label === "Black")).toMatchObject({
      available: true,
      selected: true,
    });

    r.select("Color", "White");
    flush();
    expect(r.variant()!.id).toBe("var_classic_tee_l_white");
    expect(r.availability()!.forSale).toBe(false);
    expect(r.canAddToCart()).toBe(false);
  });

  it("calls onChange and supports a controlled selection", async () => {
    const { adapter } = setup();
    const [controlled, setControlled] = createSignal<Selection>({ Color: "Red" });
    const changes: Selection[] = [];
    const r = root(() => {
      const product = createProduct(() => ({ slug: "cap" }), { adapter });
      return createVariantSelection(product, {
        selected: controlled,
        onChange: s => {
          changes.push(s);
          setControlled(s);
        },
      });
    });
    await waitFor(() => r.variant()?.id === "var_cap_red");
    r.select("Color", "Blue");
    flush();
    expect(changes).toEqual([{ Color: "Blue" }]);
    expect(r.variant()!.id).toBe("var_cap_blue");
  });

  it("keeps the selection across a refetch of the same product, resets on another product", async () => {
    const { adapter } = setup();
    const [slug, setSlug] = createSignal("classic-tee");
    const [market, setMarket] = createSignal<Market>(US);
    const r = root(() => {
      const product = createProduct(() => ({ slug: slug() }), { adapter, market });
      return createVariantSelection(product);
    });
    await waitFor(() => r.variant() !== undefined);
    r.select("Size", "M");
    flush();
    setMarket(CA);
    await waitFor(() => r.price()?.currencyCode === "CAD");
    expect(r.selected()).toEqual({ Size: "M", Color: "Black" });

    setSlug("socks");
    await waitFor(() => r.variant()?.id === "var_socks_m");
    expect(r.selected()).toEqual({ Size: "M" });
  });

  it("first-available fallback resolves an incomplete selection", async () => {
    const { adapter } = setup();
    const [sel, setSel] = createSignal<Selection>({ Size: "L" });
    const r = root(() => {
      const product = createProduct(() => ({ slug: "classic-tee" }), { adapter });
      return createVariantSelection(product, {
        selected: sel,
        onChange: setSel,
        fallback: "first-available",
      });
    });
    await waitFor(() => r.variant() !== undefined);
    expect(r.variant()!.id).toBe("var_classic_tee_l_black");
  });

  it("syncs the selection with the URL", async () => {
    history.replaceState(null, "", "/p/classic-tee?Color=White&utm=x&Size=Nope");
    const { adapter } = setup();
    const r = root(() => {
      const product = createProduct(() => ({ slug: "classic-tee" }), { adapter });
      return createVariantSelection(product, { searchParams: true });
    });
    await waitFor(() => r.variant() !== undefined);
    // Invalid values are ignored; defaults fill the rest; the URL is not rewritten on load.
    expect(r.selected()).toEqual({ Size: "S", Color: "White" });
    expect(location.search).toBe("?Color=White&utm=x&Size=Nope");

    r.select("Size", "M");
    await settle();
    await settle();
    const params = new URLSearchParams(location.search);
    expect(params.get("Size")).toBe("M");
    expect(params.get("Color")).toBe("White");
    expect(params.get("utm")).toBe("x");

    // URL → selection (back/forward, links).
    history.pushState(null, "", "/p/classic-tee?Size=L&Color=Black");
    await settle();
    expect(r.selected()).toEqual({ Size: "L", Color: "Black" });
    expect(location.search).toBe("?Size=L&Color=Black");
  });

  it("respects the searchParams allowlist", async () => {
    history.replaceState(null, "", "/p?Color=White&Size=L");
    const { adapter } = setup();
    const r = root(() => {
      const product = createProduct(() => ({ slug: "classic-tee" }), { adapter });
      return createVariantSelection(product, { searchParams: { allowed: ["Color"] } });
    });
    await waitFor(() => r.variant() !== undefined);
    expect(r.selected()).toEqual({ Size: "S", Color: "White" });
    r.select("Size", "M");
    await settle();
    await settle();
    expect(new URLSearchParams(location.search).get("Size")).toBe("L"); // not managed
  });

  describe("server resolution", () => {
    /** An engine that truncates the variant list, so only the server can resolve some selections. */
    function truncating(): { adapter: CommerceAdapter; calls: Selection[] } {
      const base = makeMemoryAdapter({
        latency: 2,
        capabilities: { product: { variantResolution: "server" } },
      });
      const calls: Selection[] = [];
      const adapter: CommerceAdapter = {
        ...base,
        product: {
          get: async (l, ctx) => {
            const p = await base.product.get(l, ctx);
            return p && { ...p, variants: p.variants.slice(0, 1), variantsComplete: false };
          },
          resolveVariant: async (id, sel, ctx) => {
            calls.push(sel);
            await sleep(15);
            return base.product.resolveVariant!(id, sel, ctx);
          },
        },
      };
      return { adapter, calls };
    }

    it("resolves loaded variants locally and asks the engine for the rest", async () => {
      const { adapter, calls } = truncating();
      const r = root(() => {
        const product = createProduct(() => ({ slug: "classic-tee" }), { adapter });
        return createVariantSelection(product, { adapter });
      });
      await waitFor(() => r.variant() !== undefined);
      expect(r.variant()!.id).toBe("var_classic_tee_s_black");
      expect(calls).toEqual([]);

      r.select("Size", "L");
      flush();
      // Until the engine answers, the old variant is still what reads return.
      const during = peek(r.variant);
      expect(!during.ok || during.value?.id === "var_classic_tee_s_black").toBe(true);
      await waitFor(() => r.variant()?.id === "var_classic_tee_l_black");
      expect(calls).toEqual([{ Size: "L", Color: "Black" }]);
      expect(r.canAddToCart()).toBe(true);

      // Truncated list: unknown combinations stay selectable.
      const white = r.options()[1]!.values.find(v => v.value.label === "White")!;
      expect(white.available).toBe(true);
    });

    it("returns undefined for an invalid value without asking the engine", async () => {
      const { adapter, calls } = truncating();
      const sel: Selection = { Size: "S", Color: "Black" };
      const [s, setS] = createSignal(sel);
      const r = root(() => {
        const product = createProduct(() => ({ slug: "classic-tee" }), { adapter });
        return createVariantSelection(product, { adapter, selected: s, onChange: setS });
      });
      await waitFor(() => r.variant() !== undefined);
      r.select("Color", "Purple");
      await settle(40);
      expect(peek(r.variant)).toEqual({ ok: true, value: undefined });
      expect(r.canAddToCart()).toBe(false);
      expect(calls).toEqual([]); // not a real option value: no engine call

      r.select("Size", "M");
      setS({ Size: "M", Color: "White" });
      await waitFor(() => calls.length === 1);
      await settle(40);
      expect(peek(r.variant)).toEqual({
        ok: true,
        value: expect.objectContaining({ id: "var_classic_tee_m_white" }),
      });
    });
  });
});

// Keep the fixture assumption explicit.
it("fixture: classic tee L/White is the unavailable combination", () => {
  const tee = sampleProducts.find(p => p.id === "prod_classic_tee") as Product;
  expect(tee.variants.filter(v => !v.availability.forSale).map(v => v.id)).toEqual([
    "var_classic_tee_l_white",
  ]);
});
