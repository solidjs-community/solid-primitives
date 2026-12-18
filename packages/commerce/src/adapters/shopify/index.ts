/**
 * Shopify Storefront API adapter (`@solid-primitives/commerce/shopify`).
 *
 * Hand-written GraphQL over `fetch`; no Shopify SDK. Verified against the
 * 2026-10 Storefront schema.
 *
 * Customer accounts are not implemented in 0.1: Shopify's Customer Account API
 * needs an OAuth 2.0 + PKCE exchange that must run in a server (BFF) handler.
 * TODO(0.2): `customer-account.ts` with login (redirect) / completeLogin /
 * logout / get, `cartBuyerIdentityUpdate({ customerAccessToken })` for
 * `attachCustomer`, and `sso=silent` on the checkout URL when logged in.
 */
import {
  defineAdapter,
  type Capabilities,
  type CommerceAdapter,
  type OpContext,
} from "../../adapter.ts";
import { CommerceError } from "../../errors.ts";
import { gql } from "../../internal/gql.ts";
import { clampPageSize, normalizeStoreDomain, type Fetch } from "../../internal/http.ts";
import { assertCartRef, currencyFallbackWarning } from "../../internal/shared.ts";
import type {
  CartRef,
  CartResult,
  CartWarning,
  CatalogPage,
  CatalogQuery,
  LineInput,
  Market,
  MarketOption,
  PageInfo,
} from "../../types.ts";
import * as doc from "./documents.ts";
import * as map from "./map.ts";
import type { SCart, SCartPayload, SFilter, SProduct, SProductCard, SVariant } from "./map.ts";

import type { ShopifyRaw } from "./map.ts";
export type { ShopifyRaw };
export { publicCartId } from "./map.ts";

/** Newest stable Storefront API version at the time of writing (2026-10, verified 2026-12). */
export const SHOPIFY_DEFAULT_API_VERSION = "2026-10";

export interface ShopifyAdapterOptions {
  /** `my-shop.myshopify.com` or a custom domain. A leading `https://` is stripped. */
  storeDomain: string;
  /** Public token (`X-Shopify-Storefront-Access-Token`). Omit for tokenless access (complexity ≤ 1000). */
  storefrontToken?: string;
  /** Private token (`Shopify-Storefront-Private-Token`). Server only: never ship it to the browser. */
  privateToken?: string;
  /** Buyer IP for private-token requests (`Shopify-Storefront-Buyer-IP`), e.g. from `getRequestEvent()`. */
  buyerIp?: () => string | undefined;
  /** Storefront API version. Default {@link SHOPIFY_DEFAULT_API_VERSION}. */
  apiVersion?: string;
  fetch?: Fetch;
  /** Attach raw Storefront nodes as `raw` (cart `raw.id` is the public id). Default `false`. */
  includeRaw?: boolean;
  /** Variants fetched per product. Default 100 (`variantsComplete` is false beyond it). */
  variantsFirst?: number;
  /** Cart lines fetched per cart op. Default 30 tokenless (complexity budget), 100 with a token. */
  linesFirst?: number;
  /** Select `quantityAvailable` (needs the `unauthenticated_read_product_inventory` scope). Default `false`. */
  inventory?: boolean;
  /** Default page size for catalog queries. Default 24, max 250. */
  pageSize?: number;
}

const SORTS = [
  { id: "featured", label: "Featured", contexts: ["collection"] },
  { id: "best-selling", label: "Best selling", contexts: ["collection"] },
  { id: "newest", label: "Newest", contexts: ["collection"] },
  { id: "price-asc", label: "Price: low to high", contexts: ["all"] },
  { id: "price-desc", label: "Price: high to low", contexts: ["all"] },
  { id: "title-asc", label: "Alphabetically, A–Z", contexts: ["collection"] },
  { id: "title-desc", label: "Alphabetically, Z–A", contexts: ["collection"] },
  { id: "relevance", label: "Relevance", contexts: ["search"] },
] satisfies { id: string; label: string; contexts: ("collection" | "search" | "all")[] }[];

type Sort = { sortKey?: string; reverse?: boolean };
/** Sort id → `ProductCollectionSortKeys` (collection), `ProductSortKeys` (root), `SearchSortKeys` (search). */
const SORT_KEYS: Record<"collection" | "root" | "search", Record<string, Sort>> = {
  collection: {
    featured: { sortKey: "COLLECTION_DEFAULT" },
    "best-selling": { sortKey: "BEST_SELLING" },
    newest: { sortKey: "CREATED", reverse: true },
    "price-asc": { sortKey: "PRICE" },
    "price-desc": { sortKey: "PRICE", reverse: true },
    "title-asc": { sortKey: "TITLE" },
    "title-desc": { sortKey: "TITLE", reverse: true },
  },
  root: {
    featured: {},
    "best-selling": { sortKey: "BEST_SELLING" },
    newest: { sortKey: "CREATED_AT", reverse: true },
    "price-asc": { sortKey: "PRICE" },
    "price-desc": { sortKey: "PRICE", reverse: true },
    "title-asc": { sortKey: "TITLE" },
    "title-desc": { sortKey: "TITLE", reverse: true },
  },
  search: {
    relevance: { sortKey: "RELEVANCE" },
    "price-asc": { sortKey: "PRICE" },
    "price-desc": { sortKey: "PRICE", reverse: true },
  },
};

/** Static capabilities of {@link shopifyAdapter}. */
export interface ShopifyCapabilities extends Capabilities {
  cart: {
    identity: "ref";
    createEmpty: true;
    discounts: { mode: "replace"; max: 250 };
    giftCards: true;
    lineMerge: "merge";
    zeroQuantity: "removes";
    concurrency: "last-write-wins";
    marketSwitch: "in-place";
    marketSwitchDropsDiscounts: false;
    checkout: "redirect";
    nestedLines: true;
  };
  product: { variantResolution: "matrix"; customizations: false; lookupBy: ("slug" | "id")[] };
  catalog: {
    pagination: "cursor";
    total: "search-only";
    facets: "dynamic";
    facetCounts: true;
    filtersWithoutCollection: "via-search";
    sorts: { id: string; label: string; contexts: ("collection" | "search" | "all")[] }[];
    predictive: true;
  };
  markets: "list";
  customer: false;
  wishlist: false;
  environment: "isomorphic";
}

/**
 * Shopify capabilities. Line merging (`cartLinesAdd` with an existing
 * merchandise id increments that line) and quantity-0-removes were observed
 * live; `discounts.max` is the documented `cartDiscountCodesUpdate` limit.
 */
export const shopifyCapabilities: ShopifyCapabilities = {
  cart: {
    identity: "ref",
    createEmpty: true,
    discounts: { mode: "replace", max: 250 },
    giftCards: true,
    lineMerge: "merge",
    zeroQuantity: "removes",
    concurrency: "last-write-wins",
    marketSwitch: "in-place",
    marketSwitchDropsDiscounts: false,
    checkout: "redirect",
    nestedLines: true,
  },
  product: { variantResolution: "matrix", customizations: false, lookupBy: ["slug", "id"] },
  catalog: {
    pagination: "cursor",
    total: "search-only",
    facets: "dynamic",
    facetCounts: true,
    filtersWithoutCollection: "via-search",
    sorts: SORTS,
    predictive: true,
  },
  markets: "list",
  customer: false,
  wishlist: false,
  environment: "isomorphic",
};

const MAX_DISCOUNT_CODES = 250;
const MAX_PAGE = 250;
const CART_GID = "gid://shopify/Cart/";
const PRODUCT_GID = "gid://shopify/Product/";
const API_VERSION_RE = /^(?:\d{4}-\d{2}|unstable)$/;

/**
 * Shopify Storefront API adapter.
 *
 * ```ts
 * const adapter = shopifyAdapter({ storeDomain: "my-shop.myshopify.com", storefrontToken: PUBLIC_TOKEN });
 * ```
 *
 * The cart ref holds the full `gid://shopify/Cart/<token>?key=<secret>`;
 * `Cart.publicId` never contains the key. Checkout URLs (which embed the key)
 * are only fetched by `cart.checkout()`, at click time.
 */
export function shopifyAdapter(
  o: ShopifyAdapterOptions,
): CommerceAdapter<ShopifyCapabilities, ShopifyRaw> {
  const domain = normalizeStoreDomain(o.storeDomain);
  const apiVersion = o.apiVersion ?? SHOPIFY_DEFAULT_API_VERSION;
  if (!API_VERSION_RE.test(apiVersion))
    throw new CommerceError("invalid-input", `Invalid Shopify apiVersion: "${apiVersion}"`, {
      field: "apiVersion",
    });
  const url = `https://${domain}/api/${apiVersion}/graphql.json`;
  const tokenless = !o.storefrontToken && !o.privateToken;
  const linesFirst = o.linesFirst ?? (tokenless ? 30 : 100);
  const variantsFirst = o.variantsFirst ?? 100;
  const pageSize = o.pageSize ?? 24;
  const inventory = !!o.inventory;
  const productByHandleQuery = doc.productQuery("handle", inventory);
  const productByIdQuery = doc.productQuery("id", inventory);
  const variantByOptionsQuery = doc.variantBySelectedOptionsQuery(inventory);
  const mapOpts: map.MapOptions = { includeRaw: o.includeRaw };

  if (o.privateToken && typeof window !== "undefined")
    // oxlint-disable-next-line no-console
    console.warn(
      "[commerce/shopify] A private Storefront token is configured in a browser context. " +
        "Private tokens are server-only; use a public token in the browser or run the adapter behind makeCommerceHandler.",
    );

  const headers = (): Record<string, string> => {
    const h: Record<string, string> = {};
    if (o.privateToken) {
      h["Shopify-Storefront-Private-Token"] = o.privateToken;
      const ip = o.buyerIp?.();
      if (ip) h["Shopify-Storefront-Buyer-IP"] = ip;
    } else if (o.storefrontToken) h["X-Shopify-Storefront-Access-Token"] = o.storefrontToken;
    return h;
  };

  const contextVars = (market: Market | undefined) => {
    const v: Record<string, string> = {};
    if (market?.country) v.country = market.country.toUpperCase();
    const language = map.toLanguageCode(market?.language);
    if (language) v.language = language;
    return v;
  };

  const run = async <T>(
    query: string,
    variables: Record<string, unknown>,
    market: Market | undefined,
    signal: AbortSignal | undefined,
  ): Promise<T> => {
    const { data } = await gql<T>({
      url,
      query,
      variables: { ...variables, ...contextVars(market) },
      headers: headers(),
      signal,
      fetch: o.fetch,
      label: "shopify",
    });
    return data;
  };

  const refData = (ref: CartRef): string =>
    assertCartRef(ref, map.SHOPIFY_ADAPTER_NAME, d => d.startsWith(CART_GID));

  const truncated = (c: SCart): CartWarning[] =>
    c.lines.pageInfo?.hasNextPage
      ? [
          {
            code: "lines-truncated",
            message: `The cart has more than ${linesFirst} lines; raise the adapter's linesFirst option to see them all.`,
          },
        ]
      : [];

  const mutate = async (
    query: string,
    field: string,
    variables: Record<string, unknown>,
    ctx: OpContext,
    opts: { lineIds?: readonly (string | undefined)[]; discountCodes?: readonly string[] } = {},
  ): Promise<CartResult<map.ShopifyRaw>> => {
    const data = await run<Record<string, SCartPayload | null>>(
      query,
      { ...variables, linesFirst },
      ctx.market,
      ctx.signal,
    );
    const payload = data[field];
    if (!payload) throw new CommerceError("transport", `Shopify returned no ${field} payload`);
    map.throwUserErrors(payload, opts.lineIds);
    if (!payload.cart) throw new CommerceError("cart-gone", "The cart no longer exists.");
    const cart = map.cart(payload.cart, mapOpts);
    const warnings = [
      ...map.warnings(payload.warnings, cart),
      ...(opts.discountCodes ? map.discountWarnings(opts.discountCodes, cart) : []),
      ...truncated(payload.cart),
    ];
    return { cart, ref: map.cartRefFrom(payload.cart.id), warnings };
  };

  const lineInput = (l: LineInput) => {
    if (l.customizations && Object.keys(l.customizations).length)
      throw new CommerceError("unsupported", "Shopify has no line customizations", {
        field: "customizations",
      });
    return {
      merchandiseId: l.merchandiseId,
      quantity: l.quantity,
      ...(l.attributes ? { attributes: toAttributes(l.attributes) } : {}),
      ...(l.sellingPlanId ? { sellingPlanId: l.sellingPlanId } : {}),
      ...(l.parentLineId ? { parent: { lineId: l.parentLineId } } : {}),
    };
  };

  const getCart = async (ref: CartRef | null, ctx: OpContext): Promise<CartResult<ShopifyRaw>> => {
    if (!ref) return { cart: null, ref: null, warnings: [] };
    const data = await run<{ cart: SCart | null }>(
      doc.CART_QUERY,
      { id: refData(ref), linesFirst },
      ctx.market,
      ctx.signal,
    );
    if (!data.cart) return { cart: null, ref: null, warnings: [] };
    return {
      cart: map.cart(data.cart, mapOpts),
      ref: map.cartRefFrom(data.cart.id),
      warnings: truncated(data.cart),
    };
  };

  const create = async (lines: LineInput[], ctx: OpContext): Promise<CartResult<ShopifyRaw>> =>
    mutate(
      doc.CART_CREATE,
      "cartCreate",
      {
        input: {
          lines: lines.map(lineInput),
          ...(ctx.market.country
            ? { buyerIdentity: { countryCode: ctx.market.country.toUpperCase() } }
            : {}),
        },
      },
      ctx,
    );

  // -------------------------------------------------------------------------
  // Catalog
  // -------------------------------------------------------------------------

  const productFilters = (q: CatalogQuery): Record<string, unknown>[] => {
    const out = (q.filters ?? []).map(token => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(token);
      } catch {}
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw new CommerceError("invalid-input", `Invalid Shopify filter token: ${token}`, {
          field: "filters",
        });
      return parsed as Record<string, unknown>;
    });
    if (q.price?.min !== undefined || q.price?.max !== undefined) {
      // PriceRangeFilter takes Floats; this is an engine filter value, not a total.
      const price: Record<string, number> = {};
      if (q.price.min !== undefined) {
        const min = Number(q.price.min);
        if (!Number.isFinite(min))
          throw new CommerceError("invalid-input", `Invalid min price: ${q.price.min}`, {
            field: "price",
          });
        price.min = min;
      }
      if (q.price.max !== undefined) {
        const max = Number(q.price.max);
        if (!Number.isFinite(max))
          throw new CommerceError("invalid-input", `Invalid max price: ${q.price.max}`, {
            field: "price",
          });
        price.max = max;
      }
      out.push({ price });
    }
    return out;
  };

  const sortFor = (context: keyof typeof SORT_KEYS, sort: string | undefined): Sort => {
    if (!sort) return {};
    const s = SORT_KEYS[context][sort];
    if (!s)
      throw new CommerceError(
        "unsupported",
        `Sort "${sort}" is not available for Shopify ${context === "search" ? "search" : "listings"}`,
        { field: "sort" },
      );
    return s;
  };

  const pageInfo = (
    p: { hasNextPage: boolean; endCursor?: string | null },
    total?: number,
  ): PageInfo => {
    const info: PageInfo = {};
    if (p.hasNextPage && p.endCursor) info.next = p.endCursor;
    else info.end = "exhausted";
    if (total !== undefined) info.total = total;
    return info;
  };

  type Conn = {
    nodes: SProductCard[];
    pageInfo: { hasNextPage: boolean; endCursor?: string | null };
  };

  const query = async (q: CatalogQuery, ctx: OpContext): Promise<CatalogPage<map.ShopifyRaw>> => {
    const first = clampPageSize(q.first, pageSize, MAX_PAGE);
    const term = q.term?.trim() ?? "";
    const filters = productFilters(q);
    const paging = { first, ...(q.cursor ? { after: q.cursor } : {}) };
    const items = (nodes: (SProductCard | Record<string, never>)[]) =>
      nodes
        .filter((n): n is SProductCard => !!(n as SProductCard).id)
        .map(n => map.productSummary(n, mapOpts));

    if (q.collection && term)
      throw new CommerceError(
        "unsupported",
        "Shopify cannot search within a collection; query the collection with filters, or search without one.",
        { field: "term" },
      );

    if (q.collection) {
      const data = await run<{ collection: { products: Conn & { filters: SFilter[] } } | null }>(
        doc.COLLECTION_PRODUCTS_QUERY,
        {
          handle: q.collection,
          ...paging,
          ...(filters.length ? { filters } : {}),
          ...sortFor("collection", q.sort),
        },
        ctx.market,
        ctx.signal,
      );
      if (!data.collection)
        throw new CommerceError("not-found", `Collection "${q.collection}" not found`, {
          field: "collection",
        });
      const c = data.collection.products;
      return {
        items: items(c.nodes),
        facets: map.facets(c.filters, q.filters),
        pageInfo: pageInfo(c.pageInfo),
      };
    }

    if (term || filters.length) {
      const data = await run<{ search: Conn & { totalCount: number; productFilters: SFilter[] } }>(
        doc.SEARCH_PRODUCTS_QUERY,
        {
          query: term,
          ...paging,
          ...(filters.length ? { productFilters: filters } : {}),
          ...sortFor("search", q.sort),
        },
        ctx.market,
        ctx.signal,
      );
      const s = data.search;
      return {
        items: items(s.nodes),
        facets: map.facets(s.productFilters, q.filters),
        pageInfo: pageInfo(s.pageInfo, s.totalCount),
      };
    }

    const data = await run<{ products: Conn }>(
      doc.ALL_PRODUCTS_QUERY,
      { ...paging, ...sortFor("root", q.sort) },
      ctx.market,
      ctx.signal,
    );
    return {
      items: items(data.products.nodes),
      facets: [],
      pageInfo: pageInfo(data.products.pageInfo),
    };
  };

  const adapter: CommerceAdapter<ShopifyCapabilities, map.ShopifyRaw> = defineAdapter<
    ShopifyCapabilities,
    map.ShopifyRaw
  >(map.SHOPIFY_ADAPTER_NAME, shopifyCapabilities, {
    cart: {
      get: getCart,
      create,
      async addLines(ref, lines, ctx) {
        if (!ref) return create(lines, ctx);
        return mutate(
          doc.CART_LINES_ADD,
          "cartLinesAdd",
          { cartId: refData(ref), lines: lines.map(lineInput) },
          ctx,
        );
      },
      async updateLines(ref, lines, ctx) {
        return mutate(
          doc.CART_LINES_UPDATE,
          "cartLinesUpdate",
          {
            cartId: refData(ref),
            lines: lines.map(l => ({
              id: l.id,
              quantity: l.quantity,
              ...(l.attributes ? { attributes: toAttributes(l.attributes) } : {}),
            })),
          },
          ctx,
          { lineIds: lines.map(l => l.id) },
        );
      },
      async removeLines(ref, ids, ctx) {
        return mutate(
          doc.CART_LINES_REMOVE,
          "cartLinesRemove",
          { cartId: refData(ref), lineIds: ids },
          ctx,
          { lineIds: ids },
        );
      },
      async setDiscountCodes(ref, codes, ctx) {
        if (codes.length > MAX_DISCOUNT_CODES)
          throw new CommerceError(
            "invalid-input",
            `Shopify accepts at most ${MAX_DISCOUNT_CODES} discount codes`,
            { field: "discountCodes" },
          );
        return mutate(
          doc.CART_DISCOUNT_CODES_UPDATE,
          "cartDiscountCodesUpdate",
          { cartId: refData(ref), discountCodes: codes },
          ctx,
          { discountCodes: codes },
        );
      },
      async addGiftCard(ref, code, ctx) {
        return mutate(
          doc.CART_GIFT_CARD_CODES_ADD,
          "cartGiftCardCodesAdd",
          { cartId: refData(ref), giftCardCodes: [code] },
          ctx,
        );
      },
      async removeGiftCard(ref, id, ctx) {
        return mutate(
          doc.CART_GIFT_CARD_CODES_REMOVE,
          "cartGiftCardCodesRemove",
          { cartId: refData(ref), appliedGiftCardIds: [id] },
          ctx,
        );
      },
      async setMarket(ref, market, ctx) {
        const next = { ...ctx, market };
        const res = market.country
          ? await mutate(
              doc.CART_BUYER_IDENTITY_UPDATE,
              "cartBuyerIdentityUpdate",
              {
                cartId: refData(ref),
                buyerIdentity: { countryCode: market.country.toUpperCase() },
              },
              next,
            )
          : await getCart(ref, next);
        if (!res.cart) throw new CommerceError("cart-gone", "The cart no longer exists.");
        const fallback = currencyFallbackWarning(market, res.cart.currencyCode);
        if (fallback) res.warnings.push(fallback);
        return res;
      },
      async checkout(ref, ctx) {
        const data = await run<{ cart: { checkoutUrl: string } | null }>(
          doc.CART_CHECKOUT_QUERY,
          { id: refData(ref) },
          ctx.market,
          ctx.signal,
        );
        if (!data.cart) throw new CommerceError("cart-gone", "The cart no longer exists.");
        return { kind: "redirect", url: data.cart.checkoutUrl };
      },
    },
    product: {
      async get(lookup, ctx) {
        if ("id" in lookup && !lookup.id.startsWith(PRODUCT_GID)) return null;
        const data = await run<{ product: SProduct | null }>(
          "slug" in lookup ? productByHandleQuery : productByIdQuery,
          {
            ...("slug" in lookup ? { handle: lookup.slug } : { id: lookup.id }),
            variantsFirst,
          },
          ctx.market,
          ctx.signal,
        );
        return data.product ? map.product(data.product, mapOpts) : null;
      },
      async resolveVariant(productId, selection, ctx) {
        if (!productId.startsWith(PRODUCT_GID)) return null;
        const data = await run<{ product: { variantBySelectedOptions: SVariant | null } | null }>(
          variantByOptionsQuery,
          {
            id: productId,
            selectedOptions: Object.entries(selection).map(([name, value]) => ({ name, value })),
          },
          ctx.market,
          ctx.signal,
        );
        const v = data.product?.variantBySelectedOptions;
        return v ? map.variant(v, mapOpts) : null;
      },
    },
    catalog: {
      query,
      async predictive(term, ctx) {
        if (!term.trim()) return { products: [], queries: [] };
        const data = await run<{
          predictiveSearch: { products: SProductCard[]; queries: { text: string }[] } | null;
        }>(doc.PREDICTIVE_SEARCH_QUERY, { query: term, limit: 10 }, ctx.market, ctx.signal);
        const r = data.predictiveSearch;
        return {
          products: (r?.products ?? []).map(p => map.productSummary(p, mapOpts)),
          queries: (r?.queries ?? []).map(q => q.text),
        };
      },
    },
    markets: {
      async list(ctx) {
        const data = await run<{
          localization: {
            availableCountries: {
              isoCode: string;
              name: string;
              currency: { isoCode: string; symbol?: string };
              availableLanguages: { isoCode: string }[];
            }[];
          };
        }>(doc.LOCALIZATION_QUERY, {}, undefined, ctx.signal);
        return data.localization.availableCountries.map((c): MarketOption => ({
          id: c.isoCode,
          label: c.name || c.isoCode,
          market: { country: c.isoCode, currencyCode: c.currency.isoCode },
          currency: {
            code: c.currency.isoCode,
            ...(c.currency.symbol ? { symbol: c.currency.symbol } : {}),
          },
          languages: c.availableLanguages.map(l => map.fromLanguageCode(l.isoCode)),
        }));
      },
    },
  });
  return adapter;
}

/** The adapter type returned by {@link shopifyAdapter}. */
export type ShopifyAdapter = CommerceAdapter<ShopifyCapabilities, ShopifyRaw>;

const toAttributes = (a: Record<string, string>) =>
  Object.entries(a).map(([key, value]) => ({ key, value }));
