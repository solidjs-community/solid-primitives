import { afterEach, describe, expect, it, vi } from "vitest";
import { createEffect, createRoot, createSignal, flush, runWithOwner, untrack } from "solid-js";
import {
  createCatalog,
  createCatalogPages,
  createPredictiveSearch,
  type CatalogFetcher,
} from "../src/catalog/create.ts";
import { makeMemoryAdapter, type MemoryAdapterOptions } from "../src/testing/index.ts";
import type { CatalogQuery, Market } from "../src/types.ts";

const US: Market = { country: "US", currencyCode: "USD" };
const CA: Market = { country: "CA", currencyCode: "CAD" };

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
  flush();
  vi.useRealTimers();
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
const act = <T>(fn: () => Promise<T>): Promise<T> => runWithOwner(null, fn);
const ids = (items: readonly { id: string }[]) => items.map(i => i.id);

function setup(o: MemoryAdapterOptions = {}) {
  const adapter = makeMemoryAdapter({ latency: 2, ...o });
  return { adapter, state: adapter.state };
}

describe("createCatalog", () => {
  it("loads the base query and exposes items, facets and pageInfo", async () => {
    const { adapter } = setup();
    const c = root(() => createCatalog(() => ({ collection: "apparel" }), { adapter }));
    await waitFor(() => c.items().length === 3);
    expect(ids(c.items())).toEqual(["prod_classic_tee", "prod_hoodie", "prod_socks"]);
    expect(c.facets().map(f => f.id)).toContain("option:Size");
    expect(c.pageInfo()).toMatchObject({ end: "exhausted", total: 3 });
    expect(c.query()).toEqual({ collection: "apparel" });
  });

  it("toggling a filter resets the cursor", async () => {
    const { adapter, state } = setup();
    const c = root(() => createCatalog(() => ({ collection: "all" }), { adapter, pageSize: 2 }));
    await waitFor(() => c.items().length === 2);
    expect(c.next()).toBe(true);
    flush();
    expect(c.query().cursor).toBe("mc_2");
    await waitFor(() => c.items()[0]!.id === "prod_cap");

    c.toggleFilter("option:Color:White");
    flush();
    expect(c.query()).toEqual({ collection: "all", filters: ["option:Color:White"], first: 2 });
    await waitFor(() => ids(c.items()).join() === "prod_classic_tee,prod_discontinued_mug");
    const white = c.facets()[1]!.values.find(v => v.token === "option:Color:White")!;
    expect(white.selected).toBe(true);

    c.toggleFilter("option:Color:White");
    flush();
    expect(c.query()).toEqual({ collection: "all", first: 2 });
    expect(state.count("catalog.query")).toBeGreaterThanOrEqual(3);
  });

  it("setters compose before a flush and reset() clears user state", async () => {
    const { adapter } = setup();
    const c = root(() => createCatalog(() => ({ collection: "all" }), { adapter }));
    await waitFor(() => c.items().length > 0);
    c.setSort("price-asc");
    c.setTerm("  tee ");
    c.setPrice({ min: "10" });
    flush();
    expect(c.query()).toEqual({
      collection: "all",
      term: "tee",
      price: { min: "10" },
      sort: "price-asc",
    });
    await waitFor(() => ids(c.items()).join() === "prod_classic_tee");
    c.reset();
    flush();
    expect(c.query()).toEqual({ collection: "all" });
  });

  it("a base change drops user state", async () => {
    const { adapter } = setup();
    const [handle, setHandle] = createSignal("apparel");
    const c = root(() => createCatalog(() => ({ collection: handle() }), { adapter }));
    await waitFor(() => c.items().length === 3);
    c.toggleFilter("available");
    flush();
    expect(c.query().filters).toEqual(["available"]);
    setHandle("accessories");
    flush();
    expect(c.query()).toEqual({ collection: "accessories" });
    await waitFor(() => c.items()[0]?.id === "prod_cap");
  });

  it("next/prev walk cursor pages", async () => {
    const { adapter } = setup();
    const c = root(() => createCatalog(() => ({ collection: "all" }), { adapter, pageSize: 4 }));
    await waitFor(() => c.items().length === 4);
    expect(c.prev()).toBe(false);
    expect(c.next()).toBe(true);
    await waitFor(() => c.items().length === 2);
    expect(ids(c.items())).toEqual(["prod_tote_bag", "prod_discontinued_mug"]);
    expect(c.pageInfo()!.end).toBe("exhausted");
    expect(c.next()).toBe(false);
    expect(c.prev()).toBe(true);
    flush();
    await waitFor(() => c.items().length === 4);
    expect(c.items()[0]!.id).toBe("prod_classic_tee");
  });

  it("offset pagination: goTo, canonical first page, sorts by context", async () => {
    const { adapter } = setup({ capabilities: { catalog: { pagination: "offset" } } });
    const c = root(() => createCatalog(() => ({ collection: "all" }), { adapter, pageSize: 2 }));
    await waitFor(() => c.items().length === 2);
    expect(c.pageInfo()!.page).toBe(1);
    expect(c.goTo).toBeTypeOf("function");
    expect(c.goTo!(3)).toBe(true);
    flush();
    expect(c.query().cursor).toBe("o:4");
    await waitFor(() => c.pageInfo()!.page === 3);
    expect(ids(c.items())).toEqual(["prod_tote_bag", "prod_discontinued_mug"]);
    expect(c.goTo!(4)).toBe(false); // past the total
    expect(c.goTo!(0)).toBe(false);
    expect(c.prev()).toBe(true);
    await waitFor(() => c.pageInfo()!.page === 2);
    expect(c.goTo!(1)).toBe(true);
    flush();
    expect(c.query().cursor).toBeUndefined(); // o:0 is the canonical first page
    expect(c.sorts().map(s => s.id)).toEqual(["relevance", "price-asc", "price-desc", "title-asc"]);
  });

  it("goTo is absent with cursor pagination; sorts are filtered by context", async () => {
    const { adapter } = setup();
    const c = root(() => createCatalog(() => ({}), { adapter }));
    expect(c.goTo).toBeUndefined();
    await waitFor(() => c.items().length > 0);
    expect(c.sorts().map(s => s.id)).toEqual(["relevance", "price-asc", "price-desc"]);
  });

  it("next() stops at the engine's maxOffset with end: engine-cap", async () => {
    const { adapter } = setup({
      capabilities: { catalog: { pagination: "offset", maxOffset: 4 } },
    });
    // A search provider that ignores the engine cap.
    const fetcher: CatalogFetcher = async (q, ctx) => {
      const off = q.cursor ? Number(q.cursor.slice(2)) : 0;
      const page = await adapter.catalog.query({ ...q, cursor: undefined, first: 100 }, ctx);
      const items = page.items.slice(off, off + 2);
      const pageInfo: CatalogQuery & Record<string, unknown> = {};
      if (off + 2 < page.items.length) pageInfo.next = `o:${off + 2}`;
      return { items, facets: [], pageInfo: { ...pageInfo, page: off / 2 + 1 } };
    };
    const c = root(() =>
      createCatalog(() => ({ collection: "all" }), { adapter, fetcher, pageSize: 2 }),
    );
    await waitFor(() => c.items().length === 2);
    expect(c.next()).toBe(true);
    await waitFor(() => c.pageInfo()?.page === 2);
    expect(c.pageInfo()).toMatchObject({ end: "engine-cap" });
    expect(c.pageInfo()!.next).toBeUndefined();
    expect(c.next()).toBe(false);
    expect(c.goTo!(3)).toBe(false);
  });

  it("re-fetches on market change", async () => {
    const { adapter, state } = setup();
    const [market, setMarket] = createSignal<Market>(US);
    const c = root(() => createCatalog(() => ({ collection: "accessories" }), { adapter, market }));
    await waitFor(() => c.items().length === 3);
    const n = state.count("catalog.query");
    setMarket(CA);
    await waitFor(
      () =>
        c.items()[0]!.price?.kind === "single" &&
        (c.items()[0]!.price as any).price.currencyCode === "CAD",
    );
    expect(state.count("catalog.query")).toBe(n + 1);
  });

  it("dimensions load only for facet-less engines", async () => {
    const plain = setup();
    const a = root(() => createCatalog(() => ({}), { adapter: plain.adapter }));
    expect(a.dimensions()).toBeUndefined();

    const { adapter } = setup({ capabilities: { catalog: { facets: "none" } } });
    let seen: unknown;
    const c = root(() => {
      const c = createCatalog(() => ({}), { adapter });
      createEffect(
        () => c.dimensions(),
        d => {
          seen = d;
        },
      );
      return c;
    });
    await waitFor(() => Array.isArray(seen));
    expect((seen as { id: string }[]).map(d => d.id)).toContain("option:Color");
    await waitFor(() => c.items().length > 0);
    expect(c.facets()).toEqual([]);
  });

  it("URL mode reads and writes the query string", async () => {
    history.replaceState(null, "", "/c/all?q=tee&filter=available&utm=1");
    const { adapter } = setup();
    const c = root(() =>
      createCatalog(() => ({ collection: "all" }), { adapter, searchParams: true }),
    );
    expect(c.query()).toEqual({ collection: "all", term: "tee", filters: ["available"] });
    await waitFor(() => c.items().length === 1);

    c.setSort("price-asc");
    c.toggleFilter("option:Size:M");
    await settle();
    const p = new URLSearchParams(location.search);
    expect(p.getAll("filter")).toEqual(["available", "option:Size:M"]);
    expect(p.get("sort")).toBe("price-asc");
    expect(p.get("utm")).toBe("1");
    expect(c.query().sort).toBe("price-asc");

    history.pushState(null, "", "/c/all?q=cap");
    await settle();
    expect(c.query()).toEqual({ collection: "all", term: "cap" });

    c.reset();
    await settle();
    expect(location.search).toBe("");
  });
});

describe("createCatalogPages", () => {
  it("loadMore appends and the pages survive the action's transition", async () => {
    const { adapter } = setup();
    const p = root(() => createCatalogPages(() => ({ collection: "all", first: 2 }), { adapter }));
    await waitFor(() => p.items.length === 2);
    expect(p.hasMore()).toBe(true);
    expect(p.facets().length).toBeGreaterThan(0);

    const run = act(() => p.loadMore());
    flush();
    expect(p.isLoadingMore()).toBe(true);
    expect(await run).toBe(true);
    await settle(10);
    expect(p.isLoadingMore()).toBe(false);
    expect(ids(p.items)).toEqual(["prod_classic_tee", "prod_hoodie", "prod_cap", "prod_socks"]);

    await act(() => p.loadMore());
    await settle(10);
    expect(p.items).toHaveLength(6);
    expect(p.hasMore()).toBe(false);
    expect(await act(() => p.loadMore())).toBe(false);
    await settle(20);
    expect(p.items).toHaveLength(6);
  });

  it("concurrent loadMore calls share one request", async () => {
    const { adapter, state } = setup();
    const p = root(() => createCatalogPages(() => ({ first: 2 }), { adapter }));
    await waitFor(() => p.items.length === 2);
    const n = state.count("catalog.query");
    const [a, b] = await Promise.all([act(() => p.loadMore()), act(() => p.loadMore())]);
    expect(a).toBe(true);
    expect(b).toBe(true);
    expect(state.count("catalog.query")).toBe(n + 1);
    await settle();
    expect(p.items).toHaveLength(4);
  });

  it("a query change resets the list and drops an in-flight page", async () => {
    const { adapter } = setup({ latency: 10 });
    const [q, setQ] = createSignal<CatalogQuery>({ collection: "all", first: 2 });
    const p = root(() => createCatalogPages(q, { adapter }));
    await waitFor(() => p.items.length === 2);
    await act(() => p.loadMore());
    await settle();
    expect(p.items).toHaveLength(4);

    const stale = act(() => p.loadMore());
    setQ({ collection: "accessories", first: 2 });
    await waitFor(() => p.items[0]?.id === "prod_cap");
    expect(await stale).toBe(false);
    await settle(20);
    expect(ids(p.items)).toEqual(["prod_cap", "prod_tote_bag"]);
    expect(p.hasMore()).toBe(true);
  });

  it("reset() drops appended pages", async () => {
    const { adapter } = setup();
    const p = root(() => createCatalogPages(() => ({ first: 2 }), { adapter }));
    await waitFor(() => p.items.length === 2);
    await act(() => p.loadMore());
    await settle();
    expect(p.items).toHaveLength(4);
    p.reset();
    flush();
    expect(p.items).toHaveLength(2);
    expect(p.hasMore()).toBe(true);
  });
});

describe("createPredictiveSearch", () => {
  it("debounces the term and skips short terms", async () => {
    const { adapter, state } = setup();
    const [term, setTerm] = createSignal("");
    const r = root(() => createPredictiveSearch(term, { adapter, debounce: 30 }));
    flush();
    expect(r()).toEqual({ products: [], queries: [] });

    setTerm("t");
    flush();
    await settle(50);
    expect(state.count("catalog.predictive")).toBe(0); // below minLength

    setTerm("ca");
    flush();
    await settle(5);
    setTerm("cap");
    flush();
    await settle(5);
    expect(state.count("catalog.predictive")).toBe(0); // still typing
    await waitFor(() => r().products.length === 1);
    expect(r().products[0]!.id).toBe("prod_cap");
    expect(r().queries).toEqual(["cap"]);
    expect(state.count("catalog.predictive")).toBe(1);

    // Clearing is immediate.
    setTerm("");
    flush();
    await settle();
    expect(r().products).toEqual([]);
  });

  it("falls back to catalog.query without a predictive op", async () => {
    const { adapter, state } = setup({ capabilities: { catalog: { predictive: false } } });
    expect(adapter.catalog.predictive).toBeUndefined();
    const [term, setTerm] = createSignal("");
    const r = root(() => createPredictiveSearch(term, { adapter, debounce: 0 }));
    setTerm("ho");
    flush();
    await waitFor(() => r().products.length === 1);
    expect(r().products[0]!.id).toBe("prod_hoodie");
    expect(r().queries).toEqual([]);
    expect(state.calls.some(c => c.op === "catalog.query")).toBe(true);
  });
});
