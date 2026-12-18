import { afterEach, describe, expect, it, vi } from "vitest";

const hydrating = vi.hoisted(() => ({ value: false }));
vi.mock("solid-js", async importOriginal => {
  const mod = await importOriginal<typeof import("solid-js")>();
  return { ...mod, isHydrating: () => hydrating.value || mod.isHydrating() };
});

import { createRoot, flush, runWithOwner } from "solid-js";
import { createCommerce, type Commerce } from "../src/context.ts";
import { createCustomer } from "../src/customer.ts";
import { memoryCartRefStorage } from "../src/cart/storage.ts";
import {
  createWishlist,
  makeLocalWishlistBackend,
  type CreateWishlistOptions,
  type WishlistStorage,
} from "../src/wishlist.ts";
import { makeMemoryAdapter, type MemoryAdapterOptions } from "../src/testing/index.ts";
import type { Market } from "../src/types.ts";

const US: Market = { country: "US", language: "en", currencyCode: "USD" };
const ctx = { market: US };

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const settle = async (ms = 0) => {
  if (ms) await sleep(ms);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  flush();
};
async function waitFor(pred: () => boolean, timeout = 1000) {
  const end = Date.now() + timeout;
  for (;;) {
    let ok = false;
    try {
      ok = pred();
    } catch {
      ok = false;
    }
    if (ok) return;
    if (Date.now() > end) throw new Error("waitFor timed out");
    await settle(2);
  }
}
const act = <T>(fn: () => Promise<T>): Promise<T> => runWithOwner(null, fn);

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const s: WishlistStorage & { data: Map<string, string> } = {
    data,
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: k => void data.delete(k),
  };
  return s;
}

const instances: Commerce[] = [];
afterEach(() => {
  hydrating.value = false;
  while (instances.length) instances.pop()!.dispose();
  flush();
});

function setup(o: MemoryAdapterOptions = {}, w: Omit<CreateWishlistOptions, "commerce"> = {}) {
  const adapter = makeMemoryAdapter({ latency: 2, ...o });
  const commerce = createCommerce({
    adapter,
    market: US,
    cartRefStorage: memoryCartRefStorage(),
    marketCookie: false,
  });
  instances.push(commerce);
  const storage = w.storage ?? fakeStorage();
  const wishlist = runWithOwner(commerce.owner, () => createWishlist({ commerce, storage, ...w }));
  return { adapter, state: adapter.state, commerce, storage, wishlist };
}

describe("makeLocalWishlistBackend", () => {
  it("adds, dedupes, removes and persists", async () => {
    const storage = fakeStorage();
    const b = makeLocalWishlistBackend({ storage, key: "w" });
    expect(await b.list(ctx)).toEqual([]);
    await b.add({ productId: "p1", addedAt: 1 }, ctx);
    await b.add({ productId: "p1", addedAt: 2 }, ctx);
    await b.add({ productId: "p1", variantId: "v1", addedAt: 3 }, ctx);
    expect(await b.list(ctx)).toEqual([
      { productId: "p1", addedAt: 1 },
      { productId: "p1", variantId: "v1", addedAt: 3 },
    ]);
    expect(JSON.parse(storage.data.get("w")!)).toHaveLength(2);
    await b.remove("p1", undefined, ctx);
    expect(await b.list(ctx)).toEqual([{ productId: "p1", variantId: "v1", addedAt: 3 }]);
    await b.clear();
    expect(storage.data.has("w")).toBe(false);
  });

  it("ignores corrupt storage", async () => {
    const storage = fakeStorage({
      w: "{not json",
      x: JSON.stringify([{ bad: 1 }, { productId: "p" }]),
    });
    expect(await makeLocalWishlistBackend({ storage, key: "w" }).list(ctx)).toEqual([]);
    expect(await makeLocalWishlistBackend({ storage, key: "x" }).list(ctx)).toEqual([
      { productId: "p", addedAt: 0 },
    ]);
  });

  it("merges without duplicates", async () => {
    const b = makeLocalWishlistBackend({ storage: fakeStorage() });
    await b.add({ productId: "a", addedAt: 1 }, ctx);
    const out = await b.merge!(
      [
        { productId: "a", addedAt: 5 },
        { productId: "b", addedAt: 6 },
      ],
      ctx,
    );
    expect(out.map(i => i.productId)).toEqual(["a", "b"]);
  });
});

describe("createWishlist (local)", () => {
  it("add / remove / toggle persist to storage", async () => {
    const { wishlist, storage, state } = setup();
    await waitFor(() => wishlist.items().length === 0);

    await act(() => wishlist.add("p1"));
    await settle();
    expect(wishlist.has("p1")).toBe(true);
    expect(wishlist.has("p1", "v1")).toBe(false);
    expect(wishlist.count()).toBe(1);

    await act(() => wishlist.toggle("p2", "v2"));
    await settle();
    expect(wishlist.has("p2", "v2")).toBe(true);
    expect(JSON.parse(storage.data.get("commerce.wishlist")!)).toHaveLength(2);

    await act(() => wishlist.toggle("p2", "v2"));
    await settle();
    expect(wishlist.has("p2", "v2")).toBe(false);

    await act(() => wishlist.remove("p1"));
    await settle();
    expect(wishlist.items()).toEqual([]);
    expect(storage.data.has("commerce.wishlist")).toBe(false);
    // logged out with "auto": the engine wishlist is never touched
    expect(state.count("wishlist.add")).toBe(0);
  });

  it("loads the stored list on a client render", async () => {
    const storage = fakeStorage({
      "commerce.wishlist": JSON.stringify([{ productId: "p9", addedAt: 1 }]),
    });
    // "local" does not wait on the customer, so this is the plain immediate load
    const { wishlist } = setup({}, { storage, backend: "local" });
    await settle();
    expect(wishlist.has("p9")).toBe(true);
  });

  it("auto mode loads the stored list once the customer is known", async () => {
    const storage = fakeStorage({
      "commerce.wishlist": JSON.stringify([{ productId: "p9", addedAt: 1 }]),
    });
    const { wishlist } = setup({}, { storage });
    await waitFor(() => wishlist.has("p9"));
  });

  it("renders empty while hydrating and loads after hydration", async () => {
    const storage = fakeStorage({
      "commerce.wishlist": JSON.stringify([{ productId: "p9", addedAt: 1 }]),
    });
    hydrating.value = true;
    const { wishlist } = setup({}, { storage, backend: "local" });
    hydrating.value = false;
    // synchronously after creation (still the hydration pass): empty, like the server
    flush();
    let early: unknown;
    try {
      early = wishlist.items();
    } catch {
      early = "pending";
    }
    expect(early === "pending" || (Array.isArray(early) && early.length === 0)).toBe(true);
    // microtasks alone (which load the list on a plain client render) must not load it
    await settle();
    expect(wishlist.items()).toEqual([]);
    await waitFor(() => wishlist.has("p9"));
  });

  it("explicit local backend never uses the engine, even logged in", async () => {
    const { wishlist, commerce, state } = setup({}, { backend: "local" });
    const customer = createCustomer({ commerce });
    await act(() =>
      customer.login({ kind: "credentials", email: "demo@example.com", password: "password" }),
    );
    await waitFor(() => customer.isLoggedIn());
    await act(() => wishlist.add("p1"));
    await settle();
    expect(wishlist.has("p1")).toBe(true);
    expect(state.count("wishlist.add")).toBe(0);
    expect(state.count("wishlist.merge")).toBe(0);
  });
});

describe("createWishlist (engine)", () => {
  it("login merges the anonymous local list into the engine once and clears local", async () => {
    const { wishlist, commerce, storage, state } = setup();
    await waitFor(() => wishlist.items().length === 0);
    await act(() => wishlist.add("p1"));
    await act(() => wishlist.add("p2", "v2"));
    await settle();
    expect(wishlist.count()).toBe(2);

    const customer = createCustomer({ commerce });
    await act(() =>
      customer.login({ kind: "credentials", email: "demo@example.com", password: "password" }),
    );
    await waitFor(() => customer.isLoggedIn());
    await waitFor(() => wishlist.count() === 2);
    expect(state.count("wishlist.merge")).toBe(1);
    expect(storage.data.has("commerce.wishlist")).toBe(false);
    const customerId = customer.customer()!.id;
    expect(state.wishlists.get(customerId)!.map(i => i.productId)).toEqual(["p1", "p2"]);

    // logged in: mutations go to the engine
    await act(() => wishlist.add("p3"));
    await waitFor(() => wishlist.has("p3"));
    expect(state.count("wishlist.add")).toBe(1);
    expect(storage.data.has("commerce.wishlist")).toBe(false);

    // logout: back to the (now empty) local list, no second merge
    await act(() => customer.logout());
    await waitFor(() => !customer.isLoggedIn());
    await waitFor(() => wishlist.count() === 0);
    await act(() =>
      customer.login({ kind: "credentials", email: "demo@example.com", password: "password" }),
    );
    await waitFor(() => wishlist.count() === 3);
    expect(state.count("wishlist.merge")).toBe(1);
  });

  it("falls back to add-each when the engine has no merge", async () => {
    const adapter = makeMemoryAdapter({ latency: 2 });
    delete (adapter.wishlist as { merge?: unknown }).merge;
    const commerce = createCommerce({
      adapter,
      market: US,
      cartRefStorage: memoryCartRefStorage(),
      marketCookie: false,
    });
    instances.push(commerce);
    const storage = fakeStorage({
      "commerce.wishlist": JSON.stringify([
        { productId: "a", addedAt: 1 },
        { productId: "b", addedAt: 2 },
      ]),
    });
    const wishlist = createRoot(() => createWishlist({ commerce, storage }));
    await waitFor(() => wishlist.count() === 2);
    const customer = createCustomer({ commerce });
    await act(() =>
      customer.login({ kind: "credentials", email: "demo@example.com", password: "password" }),
    );
    await waitFor(() => customer.isLoggedIn() && wishlist.count() === 2);
    expect(adapter.state.count("wishlist.add")).toBe(2);
    expect(storage.data.has("commerce.wishlist")).toBe(false);
  });

  it("uses local storage when the engine has no wishlist", async () => {
    const { wishlist, commerce, storage } = setup({ capabilities: { wishlist: false } });
    const customer = createCustomer({ commerce });
    await act(() =>
      customer.login({ kind: "credentials", email: "demo@example.com", password: "password" }),
    );
    await waitFor(() => customer.isLoggedIn());
    await act(() => wishlist.add("p1"));
    await settle();
    expect(wishlist.has("p1")).toBe(true);
    expect(storage.data.has("commerce.wishlist")).toBe(true);
  });
});
