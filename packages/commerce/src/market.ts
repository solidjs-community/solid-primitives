import { action, createMemo, createSignal, onCleanup, untrack, type Accessor } from "solid-js";
import { isServer } from "@solidjs/web";
import { cookieStorage } from "@solid-primitives/storage";
import type { CommerceAdapter, SessionStore } from "./adapter.ts";
import { CommerceError } from "./errors.ts";
import type { CartMutationResult, CartSession } from "./cart/session.ts";
import { marketScope } from "./cart/storage.ts";
import type { Market, MarketOption } from "./types.ts";

/** Default name of the market cookie. */
export const DEFAULT_MARKET_COOKIE = "commerce_market";

export interface CreateMarketOptions {
  /** Cookie that persists the switched market (read during SSR from the request). `false` disables it. Default `"commerce_market"`. */
  cookie?: string | false;
  /** Lists markets when `capabilities.markets === "list"`. */
  adapter?: CommerceAdapter<any, any>;
  /** Server-side credential store passed to `markets.list`. */
  session?: SessionStore;
  /** The cart session to move on a switch (a thunk, so it can be created after the market). */
  cartSession?: () => CartSession | undefined;
  /** The reactive cart: marked as affected during a switch, and its mutations are held until it re-keys. */
  cart?: () =>
    | { affects(): void; refresh(): void; holdActions<T>(work: () => Promise<T>): Promise<T> }
    | undefined;
}

export interface MarketApi {
  /** Committed current market. Never reverts after `switchMarket` resolves. */
  market: Accessor<Market>;
  /** Available markets (async) when the adapter lists them, else `undefined`. */
  markets: Accessor<MarketOption[] | undefined>;
  /** Moves the cart (per `capabilities.cart.marketSwitch`) and then commits the new market. Client only. */
  switchMarket(m: Market): Promise<CartMutationResult>;
  /**
   * Non-reactive read of the market operations should use right now: the market being switched
   * to (once the cart moved) or the committed one. Pass it as `makeCartSession`'s `market`.
   */
  peek(): Market;
}

/** Normalized structural copy (no unknown keys, no `undefined` values). */
function cleanMarket(m: unknown): Market | undefined {
  if (!m || typeof m !== "object") return undefined;
  const out: Market = {};
  for (const k of ["country", "language", "currencyCode", "channel"] as const) {
    const v = (m as Record<string, unknown>)[k];
    if (typeof v === "string" && v) out[k] = v;
  }
  return out;
}

function readCookie(name: string): Market | undefined {
  try {
    const raw = cookieStorage.getItem(name, { path: "/" });
    return raw ? cleanMarket(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
}

const sameMarket = (a: Market, b: Market) => marketScope(a) === marketScope(b);

/**
 * The shopper's market as a committed, cookie-persisted signal (readable during SSR).
 *
 * - A plain `initial` market is overridden by the cookie; a function `initial` (e.g. derived from
 *   the route) always wins over the cookie and the market follows it until `switchMarket` writes.
 * - `switchMarket(m)` is an action: `affects(cart)`, `session.setMarket(m)` (which may swap the
 *   cart ref), then a committed write of the market (the cart and every market-keyed memo re-key
 *   from it) and the cookie. Cart mutations made meanwhile wait until the cart has re-keyed.
 *
 * ```ts
 * const { market, markets, switchMarket } = createMarket({ country: "US", currencyCode: "USD" }, { adapter });
 * ```
 */
export function createMarket(
  initial: Market | (() => Market),
  o: CreateMarketOptions = {},
): MarketApi {
  const cookie = o.cookie === false ? undefined : (o.cookie ?? DEFAULT_MARKET_COOKIE);

  const [market, setMarket] =
    typeof initial === "function"
      ? createSignal<Market>(() => initial(), { equals: sameMarket, name: "commerce.market" })
      : createSignal<Market>((cookie && readCookie(cookie)) || initial, {
          equals: sameMarket,
          name: "commerce.market",
        });

  const adapter = o.adapter;
  const markets: Accessor<MarketOption[] | undefined> =
    adapter?.capabilities.markets === "list" && adapter.markets
      ? (createMemo(
          () => {
            const controller = new AbortController();
            onCleanup(() => controller.abort());
            return adapter.markets!.list(
              o.session
                ? { session: o.session, signal: controller.signal }
                : { signal: controller.signal },
            );
          },
          {
            lazy: true,
            name: "commerce.markets",
          },
        ) as Accessor<MarketOption[]>)
      : () => undefined;

  /** The target market once the cart has moved, until the committed write lands. */
  let inflight: Market | undefined;
  let switchQueue: Promise<unknown> | undefined;
  const peek = (): Market => inflight ?? untrack(market);

  const run = action(function* (m: Market) {
    const cart = o.cart?.();
    cart?.affects();
    const session = o.cartSession?.();
    const result: CartMutationResult = session
      ? yield session.setMarket(m)
      : { cart: null, warnings: [] };
    inflight = m;
    const changed = !sameMarket(m, untrack(market));
    setMarket(() => m);
    if (cookie) {
      try {
        cookieStorage.setItem(cookie, encodeURIComponent(JSON.stringify(m)), {
          path: "/",
          maxAge: 60 * 60 * 24 * 365,
          sameSite: "Lax",
        });
      } catch {
        // Cookies blocked (a sandboxed iframe, say): the market still applies, unpersisted.
      }
    }
    // A changed scope re-keys the cart through the market write; same scope: re-read.
    if (!changed) cart?.refresh();
    return result;
  });

  function switchMarket(next: Market): Promise<CartMutationResult> {
    if (isServer)
      return Promise.reject(
        new CommerceError("unsupported", "switchMarket cannot run on the server."),
      );
    const m = cleanMarket(next) ?? {};
    const cart = o.cart?.();
    const start = () => {
      const work = async () => {
        try {
          return await run(m);
        } finally {
          inflight = undefined;
        }
      };
      return cart ? cart.holdActions(work) : work();
    };
    // Start synchronously when idle so `cart.holdActions` engages before caller code continues.
    const p = switchQueue ? switchQueue.then(start, start) : start();
    const done = p.then(
      () => {
        if (switchQueue === done) switchQueue = undefined;
      },
      () => {
        if (switchQueue === done) switchQueue = undefined;
      },
    );
    switchQueue = done;
    return p;
  }

  return { market, markets, switchMarket, peek };
}
