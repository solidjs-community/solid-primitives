import {
  defineAdapter,
  type Capabilities,
  type CommerceAdapter,
  type OpContext,
} from "../../adapter.ts";
import { decodeOffsetCursor, encodeOffsetCursor } from "../../catalog/params.ts";
import { CommerceError, isCommerceError } from "../../errors.ts";
import { requestJson, type HttpOptions } from "../../internal/http.ts";
import type {
  CartRef,
  CartResult,
  CartWarning,
  CatalogPage,
  CatalogQuery,
  Dimension,
  LineInput,
  LoginStep,
  Market,
} from "../../types.ts";
import {
  mapCart,
  mapCustomer,
  mapProduct,
  mapProductSummary,
  promotionCodes,
  type MedusaCart,
  type MedusaCustomer,
  type MedusaProduct,
  type MedusaRaw,
} from "./map.ts";
import {
  makeRegionCache,
  regionsToMarketOptions,
  type MedusaRegion,
  type RegionForMarket,
} from "./regions.ts";

export type {
  MedusaRaw,
  MedusaCart,
  MedusaProduct,
  MedusaVariant,
  MedusaLineItem,
  MedusaCustomer,
} from "./map.ts";
export { publicCartId } from "./map.ts";
export {
  defaultRegionForMarket,
  regionsToMarketOptions,
  type MedusaRegion,
  type RegionForMarket,
} from "./regions.ts";

export interface MedusaAdapterOptions extends HttpOptions {
  /** Medusa backend URL, e.g. `https://api.example.com`. */
  baseUrl: string;
  /** Publishable API key (sent as `x-publishable-api-key`; scopes the sales channel). */
  publishableKey: string;
  /** Attach engine payloads as `raw` (note: the raw cart contains the cart id, which is the credential). */
  includeRaw?: boolean;
  /** Market → region id. Default: `market.channel`, then country, then currency (see `defaultRegionForMarket`). */
  regionForMarket?: RegionForMarket;
  /**
   * Where the customer JWT lives. Never `localStorage`.
   * - `"session-store"`: only in `ctx.session` (httpOnly cookie via a BFF); login without a session throws.
   * - `"memory"`: in this adapter instance (browser direct mode; do NOT use on a shared server instance).
   * - default: `ctx.session` when present, else memory in the browser; on the server without a session, login throws.
   */
  auth?: "session-store" | "memory";
  /** Path returned by `checkout()` (`{ kind: "app", path }`). */
  checkoutPath?: string;
  /** Default catalog page size when the query has no `first`. Default 12. */
  pageSize?: number;
}

/** `SessionStore` key for the customer JWT. */
export const MEDUSA_TOKEN_KEY = "medusa.customer_token";

/** Cart `fields`: all item/promotion fields plus the computed totals the mapper reads. */
export const MEDUSA_CART_FIELDS =
  "*items,*items.variant,*items.product,+items.thumbnail,+items.total,+items.subtotal,*promotions,*region,+item_subtotal,+total,+subtotal,+tax_total,+shipping_total,+discount_total";

/** Product `fields`: region-calculated prices and stock (needs `region_id` and a sales-channel-scoped key). */
export const MEDUSA_PRODUCT_FIELDS =
  "*variants.calculated_price,+variants.inventory_quantity,+variants.manage_inventory,+variants.allow_backorder";

/** Capabilities of the Medusa v2 Store API adapter. */
export const MEDUSA_CAPABILITIES: Capabilities = {
  cart: {
    identity: "ref",
    createEmpty: true,
    // No engine cap on the number of promo codes per cart.
    discounts: { mode: "incremental", max: Number.MAX_SAFE_INTEGER },
    giftCards: false,
    lineMerge: "merge",
    zeroQuantity: "removes",
    concurrency: "last-write-wins",
    marketSwitch: "in-place",
    marketSwitchDropsDiscounts: false,
    checkout: "app",
    nestedLines: false,
  },
  product: { variantResolution: "client", customizations: false, lookupBy: ["slug", "id"] },
  catalog: {
    pagination: "offset",
    total: "exact",
    facets: "none",
    facetCounts: false,
    filtersWithoutCollection: "native",
    sorts: [
      { id: "newest", label: "Newest", contexts: ["all"] },
      { id: "oldest", label: "Oldest", contexts: ["all"] },
      { id: "title-asc", label: "Name: A–Z", contexts: ["all"] },
      { id: "title-desc", label: "Name: Z–A", contexts: ["all"] },
    ],
    predictive: false,
  },
  markets: "list",
  customer: {
    login: ["credentials"],
    register: true,
    cartAssociation: "explicit",
    requiresServer: false,
  },
  wishlist: false,
  environment: "isomorphic",
};

const SORT_ORDER: Record<string, string> = {
  newest: "-created_at",
  oldest: "created_at",
  "title-asc": "title",
  "title-desc": "-title",
};

const ADAPTER = "medusa";

type Query = Record<string, string | number | readonly string[] | undefined>;

const sameCode = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Medusa v2 Store API adapter (REST over `fetch`, no SDK).
 *
 * ```ts
 * const adapter = medusaAdapter({ baseUrl: "https://api.example.com", publishableKey: "pk_..." });
 * ```
 *
 * Markets are regions (`channel` = region id). Checkout is `{ kind: "app" }`: the
 * app owns the checkout route. The cart ref holds the cart id, which is the cart
 * credential; `Cart.publicId` is a digest of it.
 */
export function medusaAdapter(o: MedusaAdapterOptions): CommerceAdapter<Capabilities, MedusaRaw> {
  const base = o.baseUrl.replace(/\/+$/, "");
  const mapOpts = { includeRaw: o.includeRaw };
  let memoryToken: string | undefined;

  // ---- tokens ----
  const useSession = (ctx?: Pick<OpContext, "session">) =>
    o.auth === "memory" ? undefined : ctx?.session;
  const getToken = (ctx?: Pick<OpContext, "session">): string | undefined => {
    const s = useSession(ctx);
    if (s) return s.get(MEDUSA_TOKEN_KEY) || undefined;
    return o.auth === "session-store" ? undefined : memoryToken;
  };
  const setToken = (ctx: Pick<OpContext, "session">, token: string | undefined) => {
    const s = useSession(ctx);
    if (s) return s.set(MEDUSA_TOKEN_KEY, token, { httpOnly: true });
    if (token === undefined) return void (memoryToken = undefined);
    if (o.auth === "session-store")
      throw new CommerceError("unsupported", 'medusa: auth "session-store" requires ctx.session.');
    if (o.auth !== "memory" && typeof document === "undefined")
      throw new CommerceError(
        "unsupported",
        "medusa: refusing to keep a customer token in shared server memory; pass a SessionStore (ctx.session).",
      );
    memoryToken = token;
  };

  // ---- http ----
  const url = (path: string, query?: Query) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query ?? {})) {
      if (v === undefined) continue;
      if (Array.isArray(v)) for (const item of v) qs.append(`${k}[]`, item);
      else qs.append(k, String(v));
    }
    const s = qs.toString();
    return `${base}${path}${s ? `?${s}` : ""}`;
  };
  const call = async <T>(
    path: string,
    init: {
      method?: string;
      query?: Query;
      body?: unknown;
      ctx?: Partial<OpContext>;
      token?: string | null;
    } = {},
  ): Promise<T> => {
    const headers: Record<string, string> = { "x-publishable-api-key": o.publishableKey };
    const token = init.token === null ? undefined : (init.token ?? getToken(init.ctx));
    if (token) headers.authorization = `Bearer ${token}`;
    const language = init.ctx?.market?.language;
    if (language) headers["x-medusa-locale"] = language;
    const { data } = await requestJson<T>(o.fetch, url(path, init.query), {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers,
      body: init.body,
      signal: init.ctx?.signal,
    });
    return data;
  };

  // ---- regions ----
  const regions = makeRegionCache(async signal => {
    const out: MedusaRegion[] = [];
    for (let offset = 0; ;) {
      const page = await call<{ regions: MedusaRegion[]; count?: number }>("/store/regions", {
        query: { fields: "*countries", limit: 100, offset },
        ctx: { signal },
      });
      out.push(...page.regions);
      offset += page.regions.length;
      if (!page.regions.length || offset >= (page.count ?? offset)) return out;
    }
  }, o.regionForMarket);
  const regionId = (ctx: OpContext) => regions.resolve(ctx.market, ctx.signal);

  // ---- cart helpers ----
  const makeRef = (id: string): CartRef => ({ adapter: ADAPTER, v: 1, data: id });
  const cartId = (ref: CartRef): string => {
    if (!ref || ref.adapter !== ADAPTER || ref.v !== 1 || typeof ref.data !== "string" || !ref.data)
      throw new CommerceError("invalid-input", "medusa: not a Medusa cart ref", { field: "ref" });
    return ref.data;
  };
  const toResult = (
    c: MedusaCart,
    ctx: OpContext,
    warnings: CartWarning[] = [],
  ): CartResult<MedusaRaw> =>
    c.completed_at
      ? { cart: null, ref: null, warnings }
      : {
          cart: mapCart(c, { ...mapOpts, loggedIn: !!getToken(ctx) }),
          ref: makeRef(c.id),
          warnings,
        };
  const cartQuery = { fields: MEDUSA_CART_FIELDS };

  /** Normalize engine failures on an existing cart. */
  const cartError = (e: unknown): unknown => {
    if (!isCommerceError(e)) return e;
    if (e.code === "not-found")
      return new CommerceError("cart-gone", e.message, { engineCode: e.engineCode, cause: e });
    if (e.code === "invalid-input" && /inventory|stock/i.test(e.message))
      return new CommerceError("out-of-stock", e.message, { engineCode: e.engineCode, cause: e });
    return e;
  };
  const onCart = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      throw cartError(e);
    }
  };

  const fetchCart = async (id: string, ctx: OpContext): Promise<MedusaCart | null> => {
    try {
      const { cart } = await call<{ cart: MedusaCart }>(`/store/carts/${encodeURIComponent(id)}`, {
        query: cartQuery,
        ctx,
      });
      return cart;
    } catch (e) {
      if (isCommerceError(e, "not-found")) return null;
      throw e;
    }
  };

  const toItem = (l: LineInput) => {
    const item: { variant_id: string; quantity: number; metadata?: Record<string, string> } = {
      variant_id: l.merchandiseId,
      quantity: l.quantity,
    };
    if (l.attributes && Object.keys(l.attributes).length) item.metadata = { ...l.attributes };
    return item;
  };

  /** Run sequential per-line mutations; a mid-way failure carries the last good cart as `partial`. */
  const sequential = async <T>(
    items: readonly T[],
    ctx: OpContext,
    initial: MedusaCart | undefined,
    step: (item: T) => Promise<MedusaCart>,
  ): Promise<MedusaCart | undefined> => {
    let last = initial;
    for (const item of items) {
      try {
        last = await step(item);
      } catch (e) {
        const err = cartError(e);
        if (last && isCommerceError(err) && !err.partial)
          throw new CommerceError(err.code, err.message, {
            field: err.field,
            lineId: err.lineId,
            engineCode: err.engineCode,
            retryable: err.retryable,
            partial: toResult(last, ctx),
            cause: err,
          });
        throw err;
      }
    }
    return last;
  };

  const create = async (lines: LineInput[], ctx: OpContext): Promise<CartResult<MedusaRaw>> =>
    onCart(async () => {
      const region_id = await regionId(ctx);
      const body: Record<string, unknown> = { items: lines.map(toItem) };
      if (region_id) body.region_id = region_id;
      const { cart } = await call<{ cart: MedusaCart }>("/store/carts", {
        query: cartQuery,
        body,
        ctx,
      });
      return toResult(cart, ctx);
    });

  const deleteLine = async (id: string, lineId: string, ctx: OpContext): Promise<MedusaCart> => {
    // DELETE returns `{ id, object: "line-item", deleted: true, parent: StoreCart }`.
    const res = await call<{ id: string; deleted: boolean; parent?: MedusaCart }>(
      `/store/carts/${encodeURIComponent(id)}/line-items/${encodeURIComponent(lineId)}`,
      { method: "DELETE", query: cartQuery, ctx },
    );
    if (res.parent) return res.parent;
    const cart = await fetchCart(id, ctx);
    if (!cart) throw new CommerceError("cart-gone", "medusa: cart not found");
    return cart;
  };

  const promoWarnings = (cart: MedusaCart, code: string, reason?: string): CartWarning[] =>
    promotionCodes(cart).some(c => sameCode(c, code))
      ? []
      : [
          {
            code: "discount-not-applicable",
            message: reason ?? `Discount code "${code}" was not applied.`,
            discountCode: code,
          },
        ];

  // ---- catalog helpers ----
  type Scope = { collection_id?: string; category_id?: string };
  const handleCache = new Map<string, Promise<Scope | null>>();
  const resolveCollection = (value: string, ctx: OpContext): Promise<Scope | null> => {
    const token = parseToken(value);
    if (token) return Promise.resolve(token);
    if (value.startsWith("pcol_")) return Promise.resolve({ collection_id: value });
    if (value.startsWith("pcat_")) return Promise.resolve({ category_id: value });
    let p = handleCache.get(value);
    if (!p) {
      p = (async (): Promise<Scope | null> => {
        const { collections } = await call<{ collections: { id: string }[] }>(
          "/store/collections",
          {
            query: { handle: value, fields: "id", limit: 1 },
            ctx,
          },
        );
        if (collections[0]) return { collection_id: collections[0].id };
        const { product_categories } = await call<{ product_categories: { id: string }[] }>(
          "/store/product-categories",
          { query: { handle: value, fields: "id", limit: 1 }, ctx },
        );
        return product_categories[0] ? { category_id: product_categories[0].id } : null;
      })();
      handleCache.set(value, p);
      p.catch(() => handleCache.delete(value));
    }
    return p;
  };

  const listAll = async <T>(
    path: string,
    key: string,
    fields: string,
    ctx: OpContext,
  ): Promise<T[]> => {
    const out: T[] = [];
    for (let offset = 0; ;) {
      const page = await call<Record<string, unknown> & { count?: number }>(path, {
        query: { fields, limit: 100, offset },
        ctx,
      });
      const items = (page[key] as T[] | undefined) ?? [];
      out.push(...items);
      offset += items.length;
      if (!items.length || offset >= (page.count ?? offset)) return out;
    }
  };

  /** POST /auth/customer/emailpass → JWT string, or a non-`done` login step. */
  async function authenticate(
    email: string,
    password: string,
    ctx: OpContext,
  ): Promise<string | LoginStep> {
    const res = await call<{
      token?: string;
      location?: string;
      verification_required?: boolean;
      mfa_challenge?: unknown;
    }>("/auth/customer/emailpass", { body: { email, password }, ctx, token: null });
    if (res.token) return res.token;
    if (res.location) return { kind: "redirect", url: res.location };
    if (res.verification_required)
      return { kind: "verification-required", message: "Verify your email address to continue." };
    if (res.mfa_challenge)
      return { kind: "verification-required", message: "Multi-factor authentication is required." };
    throw new CommerceError("engine", "medusa: unexpected authentication response");
  }

  async function done(token: string, ctx: OpContext): Promise<LoginStep> {
    try {
      const { customer } = await call<{ customer: MedusaCustomer }>("/store/customers/me", {
        ctx,
        token,
      });
      return { kind: "done", customer: mapCustomer(customer, mapOpts) };
    } catch (e) {
      setToken(ctx, undefined);
      if (isCommerceError(e, "unauthenticated") || isCommerceError(e, "not-found"))
        throw new CommerceError(
          "unauthenticated",
          "medusa: these credentials have no customer account",
          {
            cause: e,
          },
        );
      throw e;
    }
  }

  const getResult = async (id: string, ctx: OpContext): Promise<CartResult<MedusaRaw>> => {
    const cart = await fetchCart(id, ctx);
    return cart ? toResult(cart, ctx) : { cart: null, ref: null, warnings: [] };
  };

  // ---- adapter ----
  return defineAdapter<Capabilities, MedusaRaw>(ADAPTER, MEDUSA_CAPABILITIES, {
    cart: {
      async get(ref, ctx) {
        if (!ref) return { cart: null, ref: null, warnings: [] };
        return getResult(cartId(ref), ctx);
      },

      create,

      async addLines(ref, lines, ctx) {
        if (!ref) return create(lines, ctx);
        const id = cartId(ref);
        const cart = await sequential(lines, ctx, undefined, async l => {
          const res = await call<{ cart: MedusaCart }>(
            `/store/carts/${encodeURIComponent(id)}/line-items`,
            { query: cartQuery, body: toItem(l), ctx },
          );
          return res.cart;
        });
        return cart ? toResult(cart, ctx) : getResult(id, ctx);
      },

      async updateLines(ref, lines, ctx) {
        const id = cartId(ref);
        const cart = await sequential(lines, ctx, undefined, async u => {
          if (u.quantity <= 0) return deleteLine(id, u.id, ctx);
          const body: Record<string, unknown> = { quantity: u.quantity };
          if (u.attributes) body.metadata = { ...u.attributes };
          const res = await call<{ cart: MedusaCart }>(
            `/store/carts/${encodeURIComponent(id)}/line-items/${encodeURIComponent(u.id)}`,
            { query: cartQuery, body, ctx },
          );
          return res.cart;
        });
        return cart ? toResult(cart, ctx) : getResult(id, ctx);
      },

      async removeLines(ref, ids, ctx) {
        const id = cartId(ref);
        const cart = await sequential(ids, ctx, undefined, lineId => deleteLine(id, lineId, ctx));
        return cart ? toResult(cart, ctx) : getResult(id, ctx);
      },

      async addDiscountCode(ref, code, ctx) {
        const id = cartId(ref);
        try {
          const { cart } = await call<{ cart: MedusaCart }>(
            `/store/carts/${encodeURIComponent(id)}/promotions`,
            { query: cartQuery, body: { promo_codes: [code] }, ctx },
          );
          // Older Medusa versions ignore unknown/inapplicable codes: detect by diffing.
          return toResult(cart, ctx, promoWarnings(cart, code));
        } catch (e) {
          const err = cartError(e);
          // Newer versions reject unknown codes with 400; that is a warning, not a failure.
          if (isCommerceError(err, "invalid-input")) {
            const cart = await onCart(() => fetchCart(id, ctx));
            if (!cart) throw new CommerceError("cart-gone", "medusa: cart not found");
            return toResult(cart, ctx, promoWarnings(cart, code, err.message));
          }
          throw err;
        }
      },

      async removeDiscountCode(ref, code, ctx) {
        const id = cartId(ref);
        return onCart(async () => {
          // DELETE with a JSON body, as the official JS SDK sends it.
          const { cart } = await call<{ cart: MedusaCart }>(
            `/store/carts/${encodeURIComponent(id)}/promotions`,
            { method: "DELETE", query: cartQuery, body: { promo_codes: [code] }, ctx },
          );
          return toResult(cart, ctx);
        });
      },

      async setMarket(ref, market: Market, ctx) {
        const id = cartId(ref);
        const region_id = await regions.resolve(market, ctx.signal);
        if (!region_id)
          throw new CommerceError("invalid-input", "medusa: no region serves this market", {
            field: "market",
          });
        return onCart(async () => {
          const { cart } = await call<{ cart: MedusaCart }>(
            `/store/carts/${encodeURIComponent(id)}`,
            {
              query: cartQuery,
              body: { region_id },
              ctx: { ...ctx, market },
            },
          );
          const warnings: CartWarning[] = [];
          if (market.currencyCode && !sameCode(market.currencyCode, cart.currency_code))
            warnings.push({
              code: "currency-fallback",
              message: `Requested ${market.currencyCode.toUpperCase()} but the region uses ${cart.currency_code.toUpperCase()}.`,
            });
          return toResult(cart, { ...ctx, market }, warnings);
        });
      },

      async attachCustomer(ref, ctx) {
        const id = cartId(ref);
        const token = getToken(ctx);
        if (!token) throw new CommerceError("unauthenticated", "medusa: no customer is logged in");
        return onCart(async () => {
          // JS SDK `store.cart.transferCart` → POST /store/carts/{id}/customer (bearer required).
          const { cart } = await call<{ cart: MedusaCart }>(
            `/store/carts/${encodeURIComponent(id)}/customer`,
            { query: cartQuery, body: {}, ctx, token },
          );
          return toResult(cart, ctx);
        });
      },

      async checkout(ref) {
        cartId(ref);
        return o.checkoutPath ? { kind: "app", path: o.checkoutPath } : { kind: "app" };
      },
    },

    product: {
      async get(lookup, ctx) {
        const region_id = await regionId(ctx);
        const query = { fields: MEDUSA_PRODUCT_FIELDS, region_id };
        if ("slug" in lookup) {
          const { products } = await call<{ products: MedusaProduct[] }>("/store/products", {
            query: { ...query, handle: lookup.slug, limit: 1 },
            ctx,
          });
          return products[0] ? mapProduct(products[0], mapOpts) : null;
        }
        try {
          const { product } = await call<{ product: MedusaProduct }>(
            `/store/products/${encodeURIComponent(lookup.id)}`,
            { query, ctx },
          );
          return mapProduct(product, mapOpts);
        } catch (e) {
          if (isCommerceError(e, "not-found")) return null;
          throw e;
        }
      },
    },

    catalog: {
      async query(q: CatalogQuery, ctx): Promise<CatalogPage<MedusaRaw>> {
        const limit = q.first ?? o.pageSize ?? 12;
        const offset = q.cursor === undefined ? 0 : decodeOffsetCursor(q.cursor);
        if (offset === undefined)
          throw new CommerceError(
            "invalid-input",
            `medusa: invalid cursor ${JSON.stringify(q.cursor)}`,
            {
              field: "cursor",
            },
          );
        let order: string | undefined;
        if (q.sort !== undefined) {
          order = SORT_ORDER[q.sort];
          if (!order)
            throw new CommerceError(
              "invalid-input",
              `medusa: unsupported sort ${JSON.stringify(q.sort)}`,
              {
                field: "sort",
              },
            );
        }
        const collectionIds: string[] = [];
        const categoryIds: string[] = [];
        if (q.collection) {
          const scope = await resolveCollection(q.collection, ctx);
          if (!scope) return { items: [], facets: [], pageInfo: { total: 0, end: "exhausted" } };
          if (scope.collection_id) collectionIds.push(scope.collection_id);
          if (scope.category_id) categoryIds.push(scope.category_id);
        }
        for (const token of q.filters ?? []) {
          const t = parseToken(token);
          if (!t)
            throw new CommerceError(
              "invalid-input",
              `medusa: unknown filter token ${JSON.stringify(token)}`,
              {
                field: "filters",
              },
            );
          if (t.collection_id) collectionIds.push(t.collection_id);
          if (t.category_id) categoryIds.push(t.category_id);
        }
        // `q.price` is ignored: the Store API has no price filter.
        const region_id = await regionId(ctx);
        const res = await call<{
          products: MedusaProduct[];
          count: number;
          offset: number;
          limit: number;
        }>("/store/products", {
          query: {
            fields: MEDUSA_PRODUCT_FIELDS,
            limit,
            offset,
            region_id,
            order,
            q: q.term,
            collection_id: collectionIds.length ? collectionIds : undefined,
            category_id: categoryIds.length ? categoryIds : undefined,
          },
          ctx,
        });
        const items = res.products.map(p => mapProductSummary(p, mapOpts));
        const total = res.count;
        const pageInfo: CatalogPage["pageInfo"] = { total, page: Math.floor(offset / limit) + 1 };
        if (offset + res.products.length < total && res.products.length > 0)
          pageInfo.next = encodeOffsetCursor(offset + res.products.length);
        else pageInfo.end = "exhausted";
        if (offset > 0) pageInfo.prev = encodeOffsetCursor(Math.max(0, offset - limit));
        return { items, facets: [], pageInfo };
      },

      async dimensions(ctx): Promise<Dimension[]> {
        const [categories, collections] = await Promise.all([
          listAll<{ id: string; name: string }>(
            "/store/product-categories",
            "product_categories",
            "id,name,handle",
            ctx,
          ),
          listAll<{ id: string; title: string }>(
            "/store/collections",
            "collections",
            "id,title,handle",
            ctx,
          ),
        ]);
        const dims: Dimension[] = [];
        if (categories.length)
          dims.push({
            id: "category",
            label: "Category",
            values: categories.map(c => ({ token: `category:${c.id}`, label: c.name })),
          });
        if (collections.length)
          dims.push({
            id: "collection",
            label: "Collection",
            values: collections.map(c => ({ token: `collection:${c.id}`, label: c.title })),
          });
        return dims;
      },
    },

    markets: {
      async list(ctx) {
        return regionsToMarketOptions(await regions.list(ctx.signal));
      },
    },

    customer: {
      async login(req, ctx) {
        if (req.kind !== "credentials")
          throw new CommerceError("unsupported", "medusa: only credential login is supported");
        const step = await authenticate(req.email, req.password, ctx);
        if (typeof step !== "string") return step;
        setToken(ctx, step);
        return done(step, ctx);
      },

      async register(req, ctx) {
        let regToken: string;
        try {
          const res = await call<{ token: string }>("/auth/customer/emailpass/register", {
            body: { email: req.email, password: req.password },
            ctx,
            token: null,
          });
          regToken = res.token;
        } catch (e) {
          // The auth identity exists (e.g. an admin user or an earlier half-finished sign-up):
          // Medusa's guide logs in with the same credentials and creates the customer with that token.
          if (!isCommerceError(e, "unauthenticated") || !/already exists/i.test(e.message)) throw e;
          const step = await authenticate(req.email, req.password, ctx);
          if (typeof step !== "string") return step;
          regToken = step;
        }
        const body: Record<string, string> = { email: req.email };
        if (req.firstName) body.first_name = req.firstName;
        if (req.lastName) body.last_name = req.lastName;
        await call<{ customer: MedusaCustomer }>("/store/customers", {
          body,
          ctx,
          token: regToken,
        });
        // The registration token has no actor id; log in for a customer token.
        const step = await authenticate(req.email, req.password, ctx);
        if (typeof step !== "string") return step;
        setToken(ctx, step);
        return done(step, ctx);
      },

      async logout(ctx) {
        // JWT auth is stateless; `DELETE /auth/session` only destroys cookie sessions, which this adapter does not create.
        setToken(ctx, undefined);
      },

      async get(ctx) {
        const token = getToken(ctx);
        if (!token) return null;
        try {
          const { customer } = await call<{ customer: MedusaCustomer }>("/store/customers/me", {
            ctx,
            token,
          });
          return mapCustomer(customer, mapOpts);
        } catch (e) {
          if (isCommerceError(e, "unauthenticated") || isCommerceError(e, "not-found")) {
            setToken(ctx, undefined);
            return null;
          }
          throw e;
        }
      },
    },
  });
}

/** `category:<id>` / `collection:<id>` filter tokens emitted by `dimensions()`. */
function parseToken(token: string): { collection_id?: string; category_id?: string } | null {
  const i = token.indexOf(":");
  if (i <= 0 || i === token.length - 1) return null;
  const kind = token.slice(0, i);
  const id = token.slice(i + 1);
  if (kind === "category") return { category_id: id };
  if (kind === "collection") return { collection_id: id };
  return null;
}
