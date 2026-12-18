import {
  createComponent,
  createContext,
  createRoot,
  getOwner,
  onCleanup,
  runWithOwner,
  untrack,
  useContext,
  type Accessor,
  type Element,
  type Owner,
} from "solid-js";
import type { Capabilities, CommerceAdapter, SessionStore } from "./adapter.ts";
import { createCart, type CartApi } from "./cart/create.ts";
import { makeCartSession, type CartMutationResult, type CartSession } from "./cart/session.ts";
import { cookieCartRefStorage, type CartRefStorage } from "./cart/storage.ts";
import { createMarket, type MarketApi } from "./market.ts";
import type { Market, MarketOption } from "./types.ts";

export interface CreateCommerceOptions<C extends Capabilities = Capabilities> {
  adapter: CommerceAdapter<C, any>;
  /** A fixed market (the market cookie overrides it), or an accessor (e.g. from the route) that wins over the cookie. */
  market: Market | (() => Market);
  /** Where the secret cart ref lives. Default {@link cookieCartRefStorage} (readable during SSR). */
  cartRefStorage?: CartRefStorage;
  /** Server-side credential store, passed to every adapter op. */
  session?: SessionStore;
  /** Market cookie name, or `false` to not persist switches. Default `"commerce_market"`. */
  marketCookie?: string | false;
}

/** Everything a storefront needs, built once per app (and once per request on the server). */
export interface Commerce<C extends Capabilities = Capabilities> {
  adapter: CommerceAdapter<C, any>;
  capabilities: C;
  market: Accessor<Market>;
  markets: Accessor<MarketOption[] | undefined>;
  switchMarket(m: Market): Promise<CartMutationResult>;
  /** The non-reactive cart engine. */
  session: CartSession;
  /** The server credential store, when given. */
  sessionStore?: SessionStore;
  cart: CartApi;
  /** Silently re-read the cart (e.g. after a login attached it to a customer). */
  refreshCart(): void;
  /** Owner of every primitive created for this instance. */
  owner: Owner;
  /**
   * Get or create a lazily attached feature (customer, wishlist…) once per instance, under
   * the commerce owner.
   * @internal Used by `useCustomer` / `useWishlist`.
   */
  _lazy<T>(key: string, factory: (commerce: Commerce<C>) => T): T;
  /** Dispose every primitive and the cart session. */
  dispose(): void;
}

/**
 * Build the commerce instance: market, cart session and reactive cart.
 *
 * ```ts
 * const commerce = createCommerce({ adapter: shopify({ ... }), market: { country: "US" } });
 * commerce.cart.add({ merchandiseId, quantity: 1 });
 * ```
 */
export function createCommerce<C extends Capabilities>(o: CreateCommerceOptions<C>): Commerce<C> {
  return createRoot(dispose => {
    const owner = getOwner()!;
    const storage = o.cartRefStorage ?? cookieCartRefStorage();
    // Assigned below; the market reads them lazily through closures created before they exist.
    // oxlint-disable-next-line prefer-const
    let cartApi: CartApi | undefined;
    // oxlint-disable-next-line prefer-const
    let session: CartSession | undefined;

    const marketApi: MarketApi = createMarket(o.market, {
      cookie: o.marketCookie,
      adapter: o.adapter,
      session: o.session,
      cartSession: () => session,
      cart: () => cartApi,
    });

    session = makeCartSession(o.adapter, {
      storage,
      market: marketApi.peek,
      ...(o.session ? { session: o.session } : {}),
    });

    onCleanup(() => session!.dispose());

    cartApi = createCart({
      session,
      market: marketApi.market,
      capabilities: o.adapter.capabilities,
      storage,
    });

    const lazy = new Map<string, unknown>();
    const commerce: Commerce<C> = {
      adapter: o.adapter,
      capabilities: o.adapter.capabilities,
      market: marketApi.market,
      markets: marketApi.markets,
      switchMarket: marketApi.switchMarket,
      session,
      ...(o.session ? { sessionStore: o.session } : {}),
      cart: cartApi,
      refreshCart: () => cartApi!.refresh(),
      owner,
      _lazy(key, factory) {
        if (!lazy.has(key))
          lazy.set(
            key,
            runWithOwner(owner, () => factory(commerce)),
          );
        return lazy.get(key) as any;
      },
      dispose: () => {
        dispose();
      },
    };
    return commerce;
  });
}

const CommerceCtx = createContext<Commerce<any> | null>(null);

export type CommerceProviderProps =
  | ({ value?: undefined; children?: Element } & CreateCommerceOptions)
  | { value: Commerce<any>; children?: Element };

/**
 * Provides a commerce instance to descendants: pass a prebuilt `value`, or the
 * {@link createCommerce} options. `adapter`, `cartRefStorage` and `session` are read once;
 * a static `market` object is overridden by the market cookie, while a reactive getter or
 * accessor `market` wins over the cookie.
 *
 * ```tsx
 * <CommerceProvider adapter={adapter} market={{ country: "US" }}><App /></CommerceProvider>
 * ```
 */
export function CommerceProvider(props: CommerceProviderProps): Element {
  // Built once per mount: a different adapter needs a new provider (deliberate snapshot).
  const value = untrack(() => {
    if (props.value) return props.value;
    const p = props as CreateCommerceOptions;
    const desc = Object.getOwnPropertyDescriptor(p, "market");
    const isReactive = !!desc?.get || typeof p.market === "function";
    const commerce = createCommerce({
      adapter: p.adapter,
      market: isReactive
        ? () => (typeof p.market === "function" ? p.market() : p.market)
        : p.market,
      ...(p.cartRefStorage ? { cartRefStorage: p.cartRefStorage } : {}),
      ...(p.session ? { session: p.session } : {}),
      ...(p.marketCookie !== undefined ? { marketCookie: p.marketCookie } : {}),
    });
    onCleanup(() => commerce.dispose());
    return commerce;
  });
  return createComponent(CommerceCtx, {
    value,
    get children() {
      return props.children;
    },
  });
}

/** The nearest {@link CommerceProvider}'s instance. Throws outside a provider. */
export function useCommerce<C extends Capabilities = Capabilities>(): Commerce<C> {
  const c = useContext(CommerceCtx);
  if (!c) throw new Error("useCommerce: must be called inside <CommerceProvider>");
  return c;
}

/** The provider's reactive cart. */
export const useCart = (): CartApi => useCommerce().cart;

/** The provider's market accessors and `switchMarket`. */
export const useMarket = (): Pick<Commerce, "market" | "markets" | "switchMarket"> => {
  const c = useCommerce();
  return { market: c.market, markets: c.markets, switchMarket: c.switchMarket };
};
