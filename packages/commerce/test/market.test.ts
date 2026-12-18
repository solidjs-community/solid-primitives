import { afterEach, describe, expect, it } from "vitest";
import {
  createComponent,
  createEffect,
  createRoot,
  createSignal,
  flush,
  runWithOwner,
} from "solid-js";
import { render } from "@solidjs/web";
import {
  CommerceProvider,
  createCommerce,
  useCart,
  useCommerce,
  useMarket,
  type Commerce,
} from "../src/context.ts";
import { createMarket, DEFAULT_MARKET_COOKIE } from "../src/market.ts";
import { marketScope, memoryCartRefStorage } from "../src/cart/storage.ts";
import { makeMemoryAdapter, type MemoryAdapterOptions } from "../src/testing/index.ts";
import type { Market } from "../src/types.ts";

const US: Market = { country: "US", language: "en", currencyCode: "USD" };
const CA: Market = { country: "CA", language: "en", currencyCode: "CAD" };
const GB: Market = { country: "GB", language: "en", currencyCode: "GBP" };
const TEE = "var_classic_tee_s_black";

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const settle = async (ms = 0) => {
  if (ms) await sleep(ms);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  flush();
};
async function waitFor(pred: () => boolean, timeout = 1000) {
  const end = Date.now() + timeout;
  while (!pred()) {
    if (Date.now() > end) throw new Error("waitFor timed out");
    await settle(2);
  }
}
const act = <T>(fn: () => Promise<T>): Promise<T> => runWithOwner(null, fn);

const clearCookies = () => {
  for (const c of document.cookie.split(";")) {
    const name = c.split("=")[0]!.trim();
    if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  }
};

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
  flush();
  clearCookies();
});

function setup(
  o: MemoryAdapterOptions = {},
  market: Market = US,
  marketCookie: string | false = false,
) {
  const adapter = makeMemoryAdapter({ latency: 5, ...o });
  const storage = memoryCartRefStorage();
  const commerce = createCommerce({ adapter, market, cartRefStorage: storage, marketCookie });
  disposers.push(commerce.dispose);
  return { adapter, state: adapter.state, storage, commerce, cart: commerce.cart };
}

describe("createMarket", () => {
  it("lists markets when the adapter supports it", async () => {
    const adapter = makeMemoryAdapter();
    const markets = createRoot(d => {
      disposers.push(d);
      return createMarket(US, { adapter, cookie: false }).markets;
    });
    let list: unknown;
    await waitFor(() => {
      try {
        list = markets();
        return Array.isArray(list);
      } catch {
        return false;
      }
    });
    expect((list as { id: string }[]).map(m => m.id)).toEqual(["us", "ca", "gb", "de"]);
  });

  it("returns undefined markets for a fixed-market adapter", () => {
    const adapter = makeMemoryAdapter({ capabilities: { markets: "fixed" } });
    const api = createRoot(d => {
      disposers.push(d);
      return createMarket(US, { adapter, cookie: false });
    });
    expect(api.markets()).toBeUndefined();
  });

  it("reads the market cookie over a plain initial market and writes it on switch", async () => {
    document.cookie = `${DEFAULT_MARKET_COOKIE}=${encodeURIComponent(JSON.stringify(GB))}; path=/`;
    const api = createRoot(d => {
      disposers.push(d);
      return createMarket(US);
    });
    expect(api.market()).toEqual(GB);
    await act(() => api.switchMarket(CA));
    await settle();
    expect(api.market()).toEqual(CA);
    expect(document.cookie).toContain(encodeURIComponent(JSON.stringify(CA)));
  });

  it("a function initial follows its source and wins over the cookie", () => {
    document.cookie = `${DEFAULT_MARKET_COOKIE}=${encodeURIComponent(JSON.stringify(GB))}; path=/`;
    const [route, setRoute] = createSignal<Market>(US);
    const api = createRoot(d => {
      disposers.push(d);
      return createMarket(() => route());
    });
    expect(api.market()).toEqual(US);
    setRoute(CA);
    flush();
    expect(api.market()).toEqual(CA);
  });

  it("strips unknown keys from switched markets", async () => {
    const api = createRoot(d => {
      disposers.push(d);
      return createMarket(US, { cookie: false });
    });
    await act(() => api.switchMarket({ ...CA, extra: "x" } as Market));
    await settle();
    expect(api.market()).toEqual(CA);
  });
});

describe("switchMarket with a cart", () => {
  it("moves the cart in place and the market does not snap back", async () => {
    const { commerce, cart, storage } = setup();
    await waitFor(() => cart.ready());
    await act(() => cart.add({ merchandiseId: TEE, quantity: 2 }));
    await waitFor(() => cart.cart() !== null);
    expect(cart.cart()!.currencyCode).toBe("USD");

    // Every committed market value, as a rendering effect would see it.
    const seen: string[] = [];
    createRoot(d => {
      disposers.push(d);
      createEffect(
        () => marketScope(commerce.market()),
        scope => void seen.push(scope),
      );
    });
    flush();
    const res = await act(() => commerce.switchMarket(CA));
    expect(res.cart?.currencyCode).toBe("CAD");
    await waitFor(() => cart.cart()?.currencyCode === "CAD");
    for (let i = 0; i < 5; i++) await settle(5);
    expect(seen).toEqual([marketScope(US), marketScope(CA)]);
    expect(commerce.market()).toEqual(CA);
    expect(cart.lines.map(l => [l.merchandiseId, l.quantity])).toEqual([[TEE, 2]]);
    expect(storage.get(marketScope(CA))).not.toBeNull();
    expect(storage.get(marketScope(US))).toBeNull();
    expect(commerce.session.peek()?.currencyCode).toBe("CAD");
  });

  it("replays lines into a new cart for replace markets, keeping the old one under its scope", async () => {
    const { commerce, cart, storage } = setup({
      capabilities: { cart: { marketSwitch: "replace" } },
    });
    await waitFor(() => cart.ready());
    await act(() => cart.add({ merchandiseId: TEE, quantity: 1 }));
    await waitFor(() => cart.cart() !== null);
    const oldId = cart.cart()!.publicId;
    await act(() => commerce.switchMarket(CA));
    await waitFor(() => cart.cart()?.currencyCode === "CAD");
    expect(commerce.market()).toEqual(CA);
    expect(cart.cart()!.publicId).not.toBe(oldId);
    expect(storage.get(marketScope(US))).not.toBeNull();
    expect(cart.count()).toBe(1);
  });

  it("switching to the same market re-reads without changing scope", async () => {
    const { commerce, cart } = setup();
    await waitFor(() => cart.ready());
    await act(() => commerce.switchMarket({ ...US }));
    await settle();
    expect(commerce.market()).toEqual(US);
    expect(cart.ready()).toBe(true);
  });
});

describe("context", () => {
  it("useCommerce throws outside a provider", () => {
    expect(() =>
      createRoot(d => {
        disposers.push(d);
        return useCommerce();
      }),
    ).toThrow(/CommerceProvider/);
  });

  it("CommerceProvider builds an instance and exposes cart and market", async () => {
    const adapter = makeMemoryAdapter({ latency: 1 });
    let commerce!: Commerce;
    let cartOk = false;
    let marketOk = false;
    const Child = () => {
      commerce = useCommerce();
      cartOk = useCart() === commerce.cart;
      marketOk = useMarket().market === commerce.market;
      return null;
    };
    const el = document.createElement("div");
    const dispose = render(
      () =>
        createComponent(CommerceProvider, {
          adapter,
          market: US,
          cartRefStorage: memoryCartRefStorage(),
          marketCookie: false,
          get children() {
            return createComponent(Child, {});
          },
        }),
      el,
    );
    disposers.push(dispose);
    flush();
    expect(cartOk).toBe(true);
    expect(marketOk).toBe(true);
    expect(commerce.market()).toEqual(US);
    await waitFor(() => commerce.cart.ready());
  });

  it("CommerceProvider accepts a prebuilt value", () => {
    const { commerce } = setup();
    let got: Commerce | undefined;
    const el = document.createElement("div");
    const dispose = render(
      () =>
        createComponent(CommerceProvider, {
          value: commerce,
          get children() {
            return createComponent(() => {
              got = useCommerce();
              return null;
            }, {});
          },
        }),
      el,
    );
    disposers.push(dispose);
    flush();
    expect(got).toBe(commerce);
  });

  it("CommerceProvider reads the market cookie when given a static market object", () => {
    document.cookie = `${DEFAULT_MARKET_COOKIE}=${encodeURIComponent(JSON.stringify(GB))}; path=/`;
    const adapter = makeMemoryAdapter({ latency: 1 });
    let commerce!: Commerce;
    const el = document.createElement("div");
    const dispose = render(
      () =>
        createComponent(CommerceProvider, {
          adapter,
          market: US,
          cartRefStorage: memoryCartRefStorage(),
          get children() {
            return createComponent(() => {
              commerce = useCommerce();
              return null;
            }, {});
          },
        }),
      el,
    );
    disposers.push(dispose);
    flush();
    expect(commerce.market()).toEqual(GB);
  });

  it("_lazy creates a feature once under the commerce owner", () => {
    const { commerce } = setup();
    let calls = 0;
    const a = commerce._lazy("x", c => (calls++, { c }));
    const b = commerce._lazy("x", () => ({ c: null }));
    expect(a).toBe(b);
    expect(a.c).toBe(commerce);
    expect(calls).toBe(1);
  });
});
