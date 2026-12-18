import type { CatalogQuery, Cursor } from "../types.ts";

/**
 * URL search-param names used by the catalog codec.
 * `collection` is `undefined` by default because collections are usually a route param.
 */
export interface CatalogParamKeys {
  term: string;
  filter: string;
  sort: string;
  cursor: string;
  priceMin: string;
  priceMax: string;
  /** Opt-in: read/write the collection from the query string under this key. */
  collection?: string;
}

/** Default catalog search-param names. */
export const DEFAULT_CATALOG_PARAM_KEYS: Readonly<CatalogParamKeys> = Object.freeze({
  term: "q",
  filter: "filter",
  sort: "sort",
  cursor: "after",
  priceMin: "price_min",
  priceMax: "price_max",
});

export interface CatalogParamsOptions {
  keys?: Partial<CatalogParamKeys>;
}

const KNOWN_PARAM_KEYS = [
  "term",
  "filter",
  "sort",
  "cursor",
  "priceMin",
  "priceMax",
  "collection",
] as const;

function resolveKeys(keys?: Partial<CatalogParamKeys>): CatalogParamKeys {
  if (!keys) return DEFAULT_CATALOG_PARAM_KEYS;
  const out: CatalogParamKeys = { ...DEFAULT_CATALOG_PARAM_KEYS };
  for (const k of KNOWN_PARAM_KEYS) {
    const v = Object.hasOwn(keys, k) ? keys[k] : undefined;
    if (typeof v === "string" && v) out[k] = v;
  }
  return out;
}

// Decimal amount string, e.g. "10", "10.5". Anything else is dropped.
const PRICE_RE = /^\d+(?:\.\d+)?$/;

const nonEmpty = (v: string | undefined | null): string | undefined =>
  typeof v === "string" && v !== "" ? v : undefined;

const normTerm = (t: string | undefined): string | undefined => {
  if (typeof t !== "string") return undefined;
  const v = t.normalize("NFC").trim();
  return v === "" ? undefined : v;
};

const normPrice = (p: string | undefined): string | undefined => {
  if (typeof p !== "string") return undefined;
  const v = p.trim();
  return PRICE_RE.test(v) ? v : undefined;
};

/** Filter tokens are opaque: only empties are dropped; result is deduped and sorted by code unit. */
const normFilters = (f: readonly string[] | undefined): string[] | undefined => {
  if (!f || f.length === 0) return undefined;
  const out = Array.from(new Set(f.filter(t => typeof t === "string" && t !== ""))).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return out.length ? out : undefined;
};

/**
 * Returns a canonical copy of a catalog query: term NFC-normalised and trimmed, filters
 * deduped and sorted, invalid/empty values dropped, and absent fields omitted (no `undefined` keys).
 */
export function normalizeCatalogQuery(query: CatalogQuery): CatalogQuery {
  const out: CatalogQuery = {};
  const collection = nonEmpty(query.collection);
  if (collection !== undefined) out.collection = collection;
  const term = normTerm(query.term);
  if (term !== undefined) out.term = term;
  const filters = normFilters(query.filters);
  if (filters) out.filters = filters;
  const min = normPrice(query.price?.min);
  const max = normPrice(query.price?.max);
  if (min !== undefined || max !== undefined) {
    out.price = {};
    if (min !== undefined) out.price.min = min;
    if (max !== undefined) out.price.max = max;
  }
  const sort = nonEmpty(query.sort);
  if (sort !== undefined) out.sort = sort;
  if (typeof query.first === "number" && Number.isInteger(query.first) && query.first > 0)
    out.first = query.first;
  const cursor = nonEmpty(query.cursor);
  if (cursor !== undefined) out.cursor = cursor;
  return out;
}

/**
 * Parses a canonical {@link CatalogQuery} from URL search params
 * (`q`, repeated `filter`, `sort`, `after`, `price_min`, `price_max` by default).
 * `pageSize` is copied to `first`. Server and client get identical results for the same URL.
 */
export function catalogQueryFromSearchParams(
  params: URLSearchParams,
  o?: CatalogParamsOptions & { pageSize?: number },
): CatalogQuery {
  const keys = resolveKeys(o?.keys);
  return normalizeCatalogQuery({
    collection: keys.collection ? (params.get(keys.collection) ?? undefined) : undefined,
    term: params.get(keys.term) ?? undefined,
    filters: params.getAll(keys.filter),
    price: {
      min: params.get(keys.priceMin) ?? undefined,
      max: params.get(keys.priceMax) ?? undefined,
    },
    sort: params.get(keys.sort) ?? undefined,
    first: o?.pageSize,
    cursor: params.get(keys.cursor) ?? undefined,
  });
}

/**
 * Serialises a {@link CatalogQuery} into URL search params in canonical order.
 * When `base` is given, unrelated params are preserved and every managed key is replaced.
 * `first` is not serialised (page size is configuration, not URL state).
 */
export function catalogQueryToSearchParams(
  query: CatalogQuery,
  o?: CatalogParamsOptions & { base?: URLSearchParams },
): URLSearchParams {
  const keys = resolveKeys(o?.keys);
  const out = new URLSearchParams(o?.base);
  const managed = [keys.term, keys.filter, keys.priceMin, keys.priceMax, keys.sort, keys.cursor];
  if (keys.collection) managed.push(keys.collection);
  for (const k of managed) out.delete(k);

  const q = normalizeCatalogQuery(query);
  if (keys.collection && q.collection !== undefined) out.append(keys.collection, q.collection);
  if (q.term !== undefined) out.append(keys.term, q.term);
  if (q.filters) for (const f of q.filters) out.append(keys.filter, f);
  if (q.price?.min !== undefined) out.append(keys.priceMin, q.price.min);
  if (q.price?.max !== undefined) out.append(keys.priceMax, q.price.max);
  if (q.sort !== undefined) out.append(keys.sort, q.sort);
  if (q.cursor !== undefined) out.append(keys.cursor, q.cursor);
  return out;
}

/**
 * Stable string key for a catalog query (used for memo / cache identity).
 * Equivalent queries (filter order, duplicates, empty values, property order) yield the same key.
 */
export function catalogQueryKey(query: CatalogQuery): string {
  const q = normalizeCatalogQuery(query);
  return JSON.stringify([
    q.collection ?? null,
    q.term ?? null,
    q.filters ?? [],
    q.price?.min ?? null,
    q.price?.max ?? null,
    q.sort ?? null,
    q.first ?? null,
    q.cursor ?? null,
  ]);
}

function withoutCursor(query: CatalogQuery): CatalogQuery {
  const { cursor: _cursor, ...rest } = query;
  return rest;
}

/** Returns a new query with `token` added to or removed from the filters. Resets the cursor. */
export function toggleFilterToken(query: CatalogQuery, token: string): CatalogQuery {
  const current = query.filters ?? [];
  const next = current.includes(token) ? current.filter(t => t !== token) : [...current, token];
  return normalizeCatalogQuery({ ...withoutCursor(query), filters: next });
}

/** Returns a new query with the given sort (`undefined` clears it). Resets the cursor. */
export function withSort(query: CatalogQuery, sort: string | undefined): CatalogQuery {
  return normalizeCatalogQuery({ ...withoutCursor(query), sort });
}

/** Returns a new query with the given search term (`undefined`/blank clears it). Resets the cursor. */
export function withTerm(query: CatalogQuery, term: string | undefined): CatalogQuery {
  return normalizeCatalogQuery({ ...withoutCursor(query), term });
}

/** Returns a new query with the given price range (`undefined` clears it). Resets the cursor. */
export function withPrice(
  query: CatalogQuery,
  price: { min?: string; max?: string } | undefined,
): CatalogQuery {
  return normalizeCatalogQuery({ ...withoutCursor(query), price });
}

/** Returns a new query positioned at `cursor` (`undefined` returns to the first page). Keeps all other fields. */
export function withCursor(query: CatalogQuery, cursor: Cursor | undefined): CatalogQuery {
  return normalizeCatalogQuery({ ...query, cursor });
}

const OFFSET_RE = /^o:(0|[1-9]\d*)$/;

/** Encodes a non-negative integer offset as an opaque cursor (`48` → `"o:48"`). Throws `RangeError` otherwise. */
export function encodeOffsetCursor(offset: number): Cursor {
  if (!Number.isSafeInteger(offset) || offset < 0)
    throw new RangeError(`Invalid catalog offset: ${offset}`);
  return `o:${offset}`;
}

/** Decodes an offset cursor (`"o:48"` → `48`); returns `undefined` for anything that isn't one. */
export function decodeOffsetCursor(cursor: Cursor | undefined | null): number | undefined {
  if (!cursor) return undefined;
  const m = OFFSET_RE.exec(cursor);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) ? n : undefined;
}
