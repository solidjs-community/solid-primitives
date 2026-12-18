import { onCleanup, onSettled, type Accessor } from "solid-js";
import { isServer } from "@solidjs/web";
import {
  createLocationState,
  type LocationSetter,
  type LocationState,
} from "@solid-primitives/url";
import type { CommerceAdapter, OpContext, SessionStore } from "../adapter.ts";
import { useCommerce, type Commerce } from "../context.ts";
import type { Market } from "../types.ts";

/**
 * Where a read primitive gets its adapter and market: an explicit `adapter` (+ `market`), an
 * explicit `commerce` instance, or the nearest `<CommerceProvider>`.
 */
export interface CommerceSourceOptions {
  /** A commerce instance. Default: the nearest `<CommerceProvider>` (unless `adapter` is given). */
  commerce?: Pick<Commerce, "adapter" | "market" | "sessionStore">;
  /** Use this adapter directly, without a provider. */
  adapter?: CommerceAdapter<any, any>;
  /** Market for `adapter` mode. Default `{}`. */
  market?: Market | Accessor<Market>;
  /** Server credential store for `adapter` mode. */
  session?: SessionStore;
}

/** @internal Resolved read source. `adapter` is only `undefined` when `optional` was set. */
export interface CommerceSource {
  adapter: CommerceAdapter<any, any> | undefined;
  market: Accessor<Market>;
  session: SessionStore | undefined;
}

const EMPTY_MARKET: Market = Object.freeze({}) as Market;

/**
 * @internal Resolve the adapter/market a read primitive uses. With `optional`, a missing
 * provider yields `adapter: undefined` instead of throwing.
 */
export function resolveCommerceSource(
  o: CommerceSourceOptions,
  optional?: boolean,
): CommerceSource {
  if (o.adapter) {
    const m = o.market;
    return {
      adapter: o.adapter,
      market: typeof m === "function" ? m : () => m ?? EMPTY_MARKET,
      session: o.session,
    };
  }
  let c = o.commerce;
  if (!c) {
    if (optional) {
      try {
        c = useCommerce();
      } catch {
        c = undefined;
      }
    } else c = useCommerce();
  }
  if (!c) {
    const m = o.market;
    return {
      adapter: undefined,
      market: typeof m === "function" ? m : () => m ?? EMPTY_MARKET,
      session: o.session,
    };
  }
  return { adapter: c.adapter, market: c.market, session: c.sessionStore };
}

/**
 * @internal Build an {@link OpContext} for one computation: the abort signal fires when the
 * computation re-runs or is disposed. Call only inside a memo compute.
 */
export function computationContext(market: Market, session: SessionStore | undefined): OpContext {
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  const ctx: OpContext = { market, signal: controller.signal };
  if (session) ctx.session = session;
  return ctx;
}

/** @internal Non-reactive context for imperative calls (actions, handlers). */
export function plainContext(market: Market, session: SessionStore | undefined): OpContext {
  return session ? { market, session } : { market };
}

const noop = () => {};

/**
 * @internal The browser location as a reactive store, or `undefined` where it cannot be read
 * (server render without a request event or `setLocationFallback`).
 */
export function tryLocationState():
  [LocationState, { push: LocationSetter; replace: LocationSetter }] | undefined {
  try {
    return createLocationState();
  } catch {
    // Keep hydration ids aligned with the client's `createLocationState` (`onSettled`).
    if (isServer) onSettled(noop);
    return undefined;
  }
}
