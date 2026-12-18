import {
  action,
  createMemo,
  createOptimistic,
  createSignal,
  createStore,
  onCleanup,
  untrack,
  type Accessor,
  type MemoOptions,
  type Store,
} from "solid-js";
import { isServer } from "@solidjs/web";
import type { Capabilities, OpContext } from "../adapter.ts";
import { marketScope } from "../cart/storage.ts";
import { CommerceError } from "../errors.ts";
import {
  computationContext,
  plainContext,
  resolveCommerceSource,
  tryLocationState,
  type CommerceSource,
  type CommerceSourceOptions,
} from "../internal/reactive.ts";
import type {
  CatalogPage,
  CatalogQuery,
  Cursor,
  Dimension,
  Facet,
  Market,
  PageInfo,
  PredictiveResult,
  ProductSummary,
} from "../types.ts";
import {
  catalogQueryFromSearchParams,
  catalogQueryKey,
  catalogQueryToSearchParams,
  decodeOffsetCursor,
  encodeOffsetCursor,
  normalizeCatalogQuery,
  toggleFilterToken,
  withCursor,
  withPrice,
  withSort,
  withTerm,
  type CatalogParamKeys,
} from "./params.ts";

/** Fetches one catalog page. Defaults to `adapter.catalog.query`; swap in a search provider. */
export type CatalogFetcher = (query: CatalogQuery, ctx: OpContext) => Promise<CatalogPage>;

type SsrSource = "server" | "hybrid" | "client";
type CatalogCaps = Capabilities["catalog"];

const sameQuery = (a: CatalogQuery, b: CatalogQuery) => catalogQueryKey(a) === catalogQueryKey(b);

/** @internal The fetcher and catalog capabilities a catalog primitive uses. */
function catalogBackend(
  src: CommerceSource,
  fetcher: CatalogFetcher | undefined,
): { fetch: CatalogFetcher; caps: CatalogCaps | undefined } {
  const adapter = src.adapter;
  const caps = adapter?.capabilities.catalog as CatalogCaps | undefined;
  if (fetcher) return { fetch: fetcher, caps };
  if (!adapter)
    throw new Error(
      "[commerce] catalog primitives need an adapter, a <CommerceProvider> or a fetcher",
    );
  return { fetch: (q, ctx) => adapter.catalog.query(q, ctx), caps };
}

/**
 * Applies the engine's offset cap: a `next` cursor at or past `maxOffset` is dropped and the
 * page ends with `"engine-cap"`.
 */
function capPage(page: CatalogPage, caps: CatalogCaps | undefined): CatalogPage {
  const max = caps?.maxOffset;
  const next = page.pageInfo.next;
  if (caps?.pagination !== "offset" || max === undefined || next === undefined) return page;
  const offset = decodeOffsetCursor(next);
  if (offset === undefined || offset < max) return page;
  const { next: _drop, ...rest } = page.pageInfo;
  return { ...page, pageInfo: { ...rest, end: "engine-cap" } };
}

// ---------------------------------------------------------------------------
// createCatalog
// ---------------------------------------------------------------------------

export interface CreateCatalogOptions extends CommerceSourceOptions {
  /**
   * Keep the query in the URL (`q`, repeated `filter`, `sort`, `after`, `price_min`, `price_max`),
   * read on the server and the client. `history` defaults to `"push"`.
   */
  searchParams?: boolean | { keys?: Partial<CatalogParamKeys>; history?: "push" | "replace" };
  /** Page size (`first`). Default: the engine's. */
  pageSize?: number;
  /** Hydration source of the page memo. Default `"server"`. */
  ssrSource?: SsrSource;
  /** Fetch pages from somewhere else (Algolia, Meilisearch…). Default `adapter.catalog.query`. */
  fetcher?: CatalogFetcher;
}

export interface CatalogApi {
  /** The current page (async). */
  page: Accessor<CatalogPage | undefined>;
  items: Accessor<ProductSummary[]>;
  facets: Accessor<Facet[]>;
  /** Adapter filter tokens when the engine has no facets (`facets: "none"`); else `undefined`. Lazy. */
  dimensions: Accessor<Dimension[] | undefined>;
  /** Page info, with `end: "engine-cap"` once the engine's `maxOffset` is reached. */
  pageInfo: Accessor<PageInfo | undefined>;
  /** The effective query (base + user state + page size). */
  query: Accessor<CatalogQuery>;
  /** Add/remove a filter token. Resets the cursor. */
  toggleFilter(token: string): void;
  setSort(id: string | undefined): void;
  setPrice(range: { min?: string; max?: string } | undefined): void;
  setTerm(term: string | undefined): void;
  /** Go to the next page. `false` at the end (including the engine cap). */
  next(): boolean;
  /** Go to the previous page. `false` on the first page. */
  prev(): boolean;
  /** Offset engines only: go to 1-based page `n`. `false` when out of range or past `maxOffset`. */
  goTo?(n: number): boolean;
  /** Drop every user-set filter, sort, term, price and cursor. */
  reset(): void;
  /** Sorts valid for the current context (collection and/or search). */
  sorts: Accessor<CatalogCaps["sorts"]>;
}

/** Fields of `next` that differ from `base` (`first` is config, never state). */
function diffFromBase(next: CatalogQuery, base: CatalogQuery, trackClears = false): CatalogQuery {
  const out: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(next), ...(trackClears ? Object.keys(base) : [])]);
  for (const k of keys) {
    if (k === "first") continue;
    const nv = (next as Record<string, unknown>)[k];
    const bv = (base as Record<string, unknown>)[k];
    if (JSON.stringify(nv) !== JSON.stringify(bv)) out[k] = nv;
  }
  return out as CatalogQuery;
}

function sameOverrides(a: CatalogQuery, b: CatalogQuery): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.hasOwn(b, k)) return false;
    if (
      JSON.stringify((a as Record<string, unknown>)[k]) !==
      JSON.stringify((b as Record<string, unknown>)[k])
    )
      return false;
  }
  return true;
}

/**
 * A product listing page: an async page memo over the base query (collection, preset filters)
 * plus user state (filters, sort, term, price, cursor), kept in a signal or in the URL.
 *
 * Every setter resets the cursor. `sorts` is filtered by context. `goTo` exists only for offset
 * pagination, and `next()` stops at `capabilities.catalog.maxOffset` (`end: "engine-cap"`).
 * Changing the base query (e.g. another collection) drops the user state in signal mode.
 *
 * ```ts
 * const plp = createCatalog(() => ({ collection: params.handle }), { searchParams: true, pageSize: 24 });
 * <For each={plp.items()}>{p => <Card product={p()} />}</For>
 * <button onClick={() => plp.toggleFilter(value.token)}>{value.label}</button>
 * ```
 */
export function createCatalog(
  base: Accessor<Partial<CatalogQuery>>,
  o: CreateCatalogOptions = {},
): CatalogApi {
  const src = resolveCommerceSource(o, !!o.fetcher);
  const { fetch, caps } = catalogBackend(src, o.fetcher);
  const offsetMode = caps?.pagination === "offset";
  const url = o.searchParams
    ? {
        keys: typeof o.searchParams === "object" ? o.searchParams.keys : undefined,
        history:
          (typeof o.searchParams === "object" ? o.searchParams.history : undefined) ?? "push",
      }
    : undefined;
  const loc = url ? tryLocationState() : undefined;

  const baseQuery = createMemo(
    () => {
      const q = normalizeCatalogQuery(base() as CatalogQuery);
      if (o.pageSize !== undefined) q.first = o.pageSize;
      return q;
    },
    { equals: sameQuery, name: "commerce.catalog.base" },
  );

  // User state: a signal reset by base changes, or the URL.
  let setLocal: ((fn: (prev: CatalogQuery) => CatalogQuery) => CatalogQuery) | undefined;
  let overrides: Accessor<CatalogQuery>;
  if (url) {
    overrides = createMemo(
      () =>
        loc
          ? catalogQueryFromSearchParams(new URLSearchParams(loc[0].search), { keys: url.keys })
          : {},
      { equals: sameQuery, name: "commerce.catalog.url" },
    );
  } else {
    const [local, set] = createSignal<CatalogQuery>(
      () => {
        baseQuery();
        return {};
      },
      { equals: sameOverrides, name: "commerce.catalog.state" },
    );
    overrides = local;
    setLocal = set as typeof setLocal;
  }

  const merge = (b: CatalogQuery, over: CatalogQuery): CatalogQuery => {
    const merged: Record<string, unknown> = { ...b };
    for (const [k, v] of Object.entries(over)) {
      if (v === undefined) delete merged[k];
      else merged[k] = v;
    }
    const q = normalizeCatalogQuery(merged as CatalogQuery);
    if (b.first !== undefined) q.first = b.first;
    else delete q.first;
    return q;
  };

  const query = createMemo(() => merge(baseQuery(), overrides()), {
    equals: sameQuery,
    name: "commerce.catalog.query",
  });

  const marketKey = createMemo(() => marketScope(src.market()), {
    name: "commerce.catalog.market",
  });

  /** Apply `fn` to the latest query (including writes not yet flushed) and store the result. */
  function update(fn: (q: CatalogQuery) => CatalogQuery): void {
    const b = untrack(baseQuery);
    if (setLocal) {
      setLocal(prev => diffFromBase(fn(merge(b, prev)), b, true));
      return;
    }
    if (isServer || !loc) return;
    const current = new URLSearchParams(window.location.search);
    const over = catalogQueryFromSearchParams(current, { keys: url!.keys });
    const next = diffFromBase(fn(merge(b, over)), b, false);
    const params = catalogQueryToSearchParams(next, { keys: url!.keys, base: current }).toString();
    if (params === current.toString()) return;
    loc[1][url!.history]("search", params ? `?${params}` : "");
  }

  const pageOpts: MemoOptions<CatalogPage> = { name: "commerce.catalog.page" };
  if (o.ssrSource) pageOpts.ssrSource = o.ssrSource;
  const page = createMemo<CatalogPage>(() => {
    const q = query();
    marketKey();
    const ctx = computationContext(untrack(src.market), src.session);
    return fetch(q, ctx).then(p => capPage(p, caps));
  }, pageOpts);

  /** Last answered page for imperative reads (undefined before the first answer). */
  const peekPage = (): CatalogPage | undefined => {
    try {
      return untrack(page);
    } catch {
      return undefined;
    }
  };

  const items: Accessor<ProductSummary[]> = () => page().items;
  const facets: Accessor<Facet[]> = () => page().facets;
  const pageInfo: Accessor<PageInfo | undefined> = () => page().pageInfo;

  const adapter = src.adapter;
  const dimensions: Accessor<Dimension[] | undefined> =
    caps?.facets === "none" && adapter?.catalog.dimensions
      ? (createMemo(
          () => {
            marketKey();
            return adapter.catalog.dimensions!(
              computationContext(untrack(src.market), src.session),
            );
          },
          { lazy: true, name: "commerce.catalog.dimensions" },
        ) as Accessor<Dimension[]>)
      : () => undefined;

  const sortAllowed = (q: CatalogQuery, s: CatalogCaps["sorts"][number]) =>
    s.contexts.some(
      c =>
        c === "all" ||
        (c === "collection" && q.collection !== undefined) ||
        (c === "search" && q.term !== undefined),
    );

  const sorts = createMemo(
    () => {
      const q = query();
      return (caps?.sorts ?? []).filter(s => sortAllowed(q, s));
    },
    { name: "commerce.catalog.sorts" },
  );

  const setCursor = (cursor: Cursor | undefined) =>
    update(q => withCursor(q, offsetMode && decodeOffsetCursor(cursor) === 0 ? undefined : cursor));

  function next(): boolean {
    const info = peekPage()?.pageInfo;
    if (!info?.next) return false;
    setCursor(info.next);
    return true;
  }

  function prev(): boolean {
    const info = peekPage()?.pageInfo;
    if (!info?.prev) return false;
    setCursor(info.prev);
    return true;
  }

  function pageSize(): number | undefined {
    const q = untrack(query);
    if (q.first !== undefined) return q.first;
    const p = peekPage();
    if (!p) return undefined;
    const offset = decodeOffsetCursor(q.cursor) ?? 0;
    const n = p.pageInfo.page;
    if (n !== undefined && n > 1 && offset > 0) return offset / (n - 1);
    return p.items.length || undefined;
  }

  const api: CatalogApi = {
    page,
    items,
    facets,
    dimensions,
    pageInfo,
    query,
    toggleFilter: token => update(q => toggleFilterToken(q, token)),
    setSort: id => update(q => withSort(q, id)),
    setPrice: range => update(q => withPrice(q, range)),
    setTerm: term =>
      update(q => {
        const next = withTerm(q, term);
        if (next.sort && caps) {
          const def = caps.sorts.find(s => s.id === next.sort);
          if (def && !sortAllowed(next, def)) delete next.sort;
        }
        return next;
      }),
    next,
    prev,
    // Everything back to the base query: the stored diff (signal or URL) becomes empty.
    reset: () => update(() => untrack(baseQuery)),
    sorts,
  };

  if (offsetMode)
    api.goTo = (n: number): boolean => {
      if (!Number.isInteger(n) || n < 1) return false;
      const size = pageSize();
      if (!size) return false;
      const offset = (n - 1) * size;
      const max = caps?.maxOffset;
      if (max !== undefined && offset >= max) return false;
      const total = peekPage()?.pageInfo.total;
      if (total !== undefined && offset > 0 && offset >= total) return false;
      setCursor(offset === 0 ? undefined : encodeOffsetCursor(offset));
      return true;
    };

  return api;
}

// ---------------------------------------------------------------------------
// createCatalogPages
// ---------------------------------------------------------------------------

export interface CreateCatalogPagesOptions extends CommerceSourceOptions {
  /** Hydration source of the first-page memo. Default `"server"`. */
  ssrSource?: SsrSource;
  fetcher?: CatalogFetcher;
}

export interface CatalogPagesApi {
  /** First page plus every loaded page (de-duplicated by id). */
  items: Store<ProductSummary[]>;
  /** Facets of the first page. */
  facets: Accessor<Facet[]>;
  hasMore: Accessor<boolean>;
  /** Append the next page. An `action`: call it from event handlers. Resolves `false` when there was nothing to load. */
  loadMore(): Promise<boolean>;
  /** `true` while `loadMore` is in flight. */
  isLoadingMore: Accessor<boolean>;
  /** Drop appended pages and show the first page again. */
  reset(): void;
}

interface FirstPage {
  page: CatalogPage;
  query: CatalogQuery;
  market: Market;
}

interface PagesMeta {
  next?: Cursor;
  end?: PageInfo["end"];
}

/** Appends `items` to `target`, skipping ids already in it. */
function appendItems(target: ProductSummary[], items: readonly ProductSummary[]): void {
  const seen = new Set(target.map(i => i.id));
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    target.push(item);
  }
}

/**
 * Infinite scroll ("load more") over a query.
 *
 * The first page is an async memo (rendered and serialized during SSR). Later pages are
 * appended to an internal store inside the `loadMore` action, so they are committed data that
 * survives the action's transition. A query or market change resets the list to the new first page.
 *
 * ```ts
 * const plp = createCatalog(() => ({ collection: "all" }));
 * const feed = createCatalogPages(plp.query);
 * <For each={feed.items}>{p => <Card product={p()} />}</For>
 * <Show when={feed.hasMore()}><button onClick={feed.loadMore}>More</button></Show>
 * ```
 */
export function createCatalogPages(
  query: Accessor<CatalogQuery>,
  o: CreateCatalogPagesOptions = {},
): CatalogPagesApi {
  const src = resolveCommerceSource(o, !!o.fetcher);
  const { fetch, caps } = catalogBackend(src, o.fetcher);

  const key = createMemo(
    () => {
      const q = normalizeCatalogQuery(query());
      delete q.cursor;
      return { q, market: src.market() };
    },
    {
      equals: (a, b) =>
        catalogQueryKey(a.q) === catalogQueryKey(b.q) &&
        marketScope(a.market) === marketScope(b.market),
      name: "commerce.catalogPages.key",
    },
  );

  // Bumped on every new first page (query/market change) and on reset, so an in-flight
  // `loadMore` for an older list is aborted and dropped.
  let gen = 0;
  let loadMoreController: AbortController | undefined;
  let inflight: { gen: number; promise: Promise<boolean> } | undefined;

  const cancelLoadMore = () => {
    gen++;
    loadMoreController?.abort();
    loadMoreController = undefined;
    inflight = undefined;
  };
  onCleanup(cancelLoadMore);

  const firstOpts: MemoOptions<FirstPage> = { name: "commerce.catalogPages.first" };
  if (o.ssrSource) firstOpts.ssrSource = o.ssrSource;
  const first = createMemo<FirstPage>(() => {
    const { q, market } = key();
    cancelLoadMore();
    const ctx = computationContext(market, src.session);
    return fetch(q, ctx).then(page => ({ page: capPage(page, caps), query: q, market }));
  }, firstOpts);

  // Internal stores derived from the first page (a new first page refills them); `loadMore`
  // appends through their setters. The items store's root is the array itself, so `items` is one
  // stable proxy: reading it while the first page loads suspends like any async read.
  const [items, setItems] = createStore<ProductSummary[]>(
    d => {
      const f = first();
      d.splice(0, d.length, ...f.page.items);
    },
    [],
    { name: "commerce.catalogPages.items" },
  );
  const [meta, setMeta] = createStore<PagesMeta>(
    d => {
      const info = first().page.pageInfo;
      d.next = info.next;
      d.end = info.end;
    },
    {},
    { name: "commerce.catalogPages.meta" },
  );

  const [loading, setLoading] = createOptimistic(false);

  const run = action(function* (
    f: FirstPage,
    cursor: Cursor,
    startGen: number,
    signal: AbortSignal | undefined,
  ) {
    setLoading(true);
    const ctx = plainContext(f.market, src.session);
    if (signal) ctx.signal = signal;
    const page: CatalogPage = yield fetch({ ...f.query, cursor }, ctx).then(p => capPage(p, caps));
    if (gen !== startGen) return false;
    setItems(d => appendItems(d, page.items));
    setMeta(d => {
      d.next = page.pageInfo.next;
      d.end = page.pageInfo.end;
    });
    return true;
  });

  function loadMore(): Promise<boolean> {
    if (isServer)
      return Promise.reject(new CommerceError("unsupported", "loadMore cannot run on the server."));
    if (inflight && inflight.gen === gen) return inflight.promise;
    let f: FirstPage;
    try {
      f = untrack(first);
    } catch {
      return Promise.resolve(false);
    }
    const cursor = untrack(() => meta.next);
    if (!cursor) return Promise.resolve(false);
    const startGen = gen;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : undefined;
    loadMoreController = controller;
    const p = run(f, cursor, startGen, controller?.signal);
    const entry = { gen: startGen, promise: p };
    inflight = entry;
    const clear = () => {
      if (inflight === entry) inflight = undefined;
      if (loadMoreController === controller) loadMoreController = undefined;
    };
    p.then(clear, clear);
    return p;
  }

  return {
    items,
    facets: () => first().page.facets,
    hasMore: () => !!meta.next,
    loadMore,
    isLoadingMore: loading,
    reset: () => {
      let f: FirstPage;
      try {
        f = untrack(first);
      } catch {
        return;
      }
      cancelLoadMore();
      setItems(d => {
        d.splice(0, d.length, ...f.page.items);
      });
      setMeta(d => {
        d.next = f.page.pageInfo.next;
        d.end = f.page.pageInfo.end;
      });
    },
  };
}

// ---------------------------------------------------------------------------
// createPredictiveSearch
// ---------------------------------------------------------------------------

export interface CreatePredictiveSearchOptions extends CommerceSourceOptions {
  /** Milliseconds to wait after the last keystroke. Default `150`. */
  debounce?: number;
  /** Terms shorter than this (trimmed) give an empty result without a request. Default `2`. */
  minLength?: number;
}

const EMPTY_RESULT: PredictiveResult = Object.freeze({
  products: Object.freeze([]) as unknown as ProductSummary[],
  queries: Object.freeze([]) as unknown as string[],
}) as PredictiveResult;

/**
 * Search-as-you-type results for a term, debounced. Uses `catalog.predictive` when the engine has
 * it, else `catalog.query({ term, first: 5 })` (with no query suggestions).
 *
 * Client-only: the server and the hydrating client render the empty result (`ssrSource: "client"`),
 * and results start loading once hydration completes. Read it under `<Loading>` or check
 * `isPending(results)` while results load.
 *
 * ```ts
 * const [term, setTerm] = createSignal("");
 * const results = createPredictiveSearch(term);
 * <input onInput={e => setTerm(e.currentTarget.value)} />
 * <Loading><For each={results().products}>{p => <a href={`/p/${p().slug}`}>{p().title}</a>}</For></Loading>
 * ```
 */
export function createPredictiveSearch(
  term: Accessor<string>,
  o: CreatePredictiveSearchOptions = {},
): Accessor<PredictiveResult> {
  const src = resolveCommerceSource(o);
  const adapter = src.adapter!;
  const wait = o.debounce ?? 150;
  const minLength = o.minLength ?? 2;
  const predictive = adapter.capabilities.catalog.predictive && adapter.catalog.predictive;

  const key = createMemo(
    () => {
      const s = (term() ?? "").trim();
      return { term: s.length >= minLength ? s : "", scope: marketScope(src.market()) };
    },
    {
      equals: (a, b) => a.term === b.term && a.scope === b.scope,
      name: "commerce.predictive.key",
    },
  );

  return createMemo<PredictiveResult>(
    () => {
      const { term: t } = key();
      if (!t) return EMPTY_RESULT;
      const ctx = computationContext(untrack(src.market), src.session);
      const run = () =>
        predictive
          ? adapter.catalog.predictive!(t, ctx)
          : adapter.catalog
              .query({ term: t, first: 5 }, ctx)
              .then(page => ({ products: page.items, queries: [] }));
      if (wait <= 0) return run();
      return new Promise<PredictiveResult>((resolve, reject) => {
        const id = setTimeout(() => run().then(resolve, reject), wait);
        onCleanup(() => clearTimeout(id));
      });
    },
    { ssrSource: "client", loadingValue: EMPTY_RESULT, name: "commerce.predictive" },
  );
}
