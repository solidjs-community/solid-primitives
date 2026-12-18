import { isServer } from "@solidjs/web";
import { cookieStorage, type CookieOptions } from "@solid-primitives/storage";
import type { CartRef, Market } from "../types.ts";

/**
 * Persists the opaque, secret {@link CartRef} per market scope (see {@link marketScope}).
 * Implementations must never expose the ref to rendering code.
 */
export interface CartRefStorage {
  get(scope: string): CartRef | null;
  set(scope: string, ref: CartRef | null): void;
}

/**
 * Stable string key for a market: used as the cart-ref storage scope and as a cache key.
 * Field order and casing are normalized, so `{ country: "us" }` and `{ country: "US" }` match.
 *
 * ```ts
 * marketScope({ country: "US", currencyCode: "usd" }); // "c=US;cur=USD"
 * marketScope({}); // "default"
 * ```
 */
export function marketScope(m: Market): string {
  const parts: string[] = [];
  if (m.country) parts.push(`c=${m.country.toUpperCase()}`);
  if (m.language) parts.push(`l=${m.language.toLowerCase()}`);
  if (m.currencyCode) parts.push(`cur=${m.currencyCode.toUpperCase()}`);
  if (m.channel) parts.push(`ch=${m.channel}`);
  return parts.length ? parts.join(";") : "default";
}

/** Short, cookie-name-safe hash of a scope (FNV-1a, base36). */
export function scopeHash(scope: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < scope.length; i++) {
    h ^= scope.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Parses a persisted ref, returning `null` for anything that is not a well-formed {@link CartRef}. */
export function parseCartRef(raw: string | null | undefined): CartRef | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v &&
      typeof v === "object" &&
      typeof v.adapter === "string" &&
      v.v === 1 &&
      typeof v.data === "string"
      ? { adapter: v.adapter, v: 1, data: v.data }
      : null;
  } catch {
    return null;
  }
}

export interface CookieCartRefStorageOptions {
  /** Cookie name for a scope. Default `commerce_cart_<hash(scope)>`. */
  name?: (scope: string) => string;
  /** Seconds. Default 14 days. */
  maxAge?: number;
  /** Default `"Lax"`. */
  sameSite?: "None" | "Lax" | "Strict";
  secure?: boolean;
  /** Default `"/"`. */
  path?: string;
  domain?: string;
  /** Override request headers during SSR (defaults to `getRequestEvent()`). */
  getRequestHeaders?: () => Headers;
  /** Override response headers during SSR (defaults to `getRequestEvent()`). */
  getResponseHeaders?: () => Headers;
}

const DEFAULT_MAX_AGE = 60 * 60 * 24 * 14;

/**
 * Cart-ref storage in a cookie per market scope, built on `@solid-primitives/storage`'s
 * `cookieStorage`: during SSR it reads the request `Cookie` header and writes `Set-Cookie`
 * to the response of the current request event.
 *
 * The cookie is readable from JS (the same trade-off Hydrogen makes). Use
 * {@link serverManagedCartRef} with an httpOnly cookie owned by a server handler to avoid that.
 */
export function cookieCartRefStorage(o: CookieCartRefStorageOptions = {}): CartRefStorage {
  const name = o.name ?? (scope => `commerce_cart_${scopeHash(scope)}`);
  const options = (): CookieOptions => {
    const opts: NonNullable<CookieOptions> = {
      path: o.path ?? "/",
      maxAge: o.maxAge ?? DEFAULT_MAX_AGE,
      sameSite: o.sameSite ?? "Lax",
    };
    if (o.secure !== undefined) opts.secure = o.secure;
    if (o.domain !== undefined) opts.domain = o.domain;
    if (o.getRequestHeaders) opts.getRequestHeaders = o.getRequestHeaders;
    if (o.getResponseHeaders) opts.getResponseHeaders = o.getResponseHeaders;
    return opts;
  };
  // Where cookies are blocked (a sandboxed iframe, a strict privacy mode), `document.cookie`
  // throws; keep refs in memory instead, so the cart still works for the page's lifetime.
  const fallback = new Map<string, CartRef>();
  return {
    get(scope) {
      try {
        // cookieStorage.getItem decodes once; values are written URI-encoded.
        return parseCartRef(cookieStorage.getItem(name(scope), options()));
      } catch {
        return fallback.get(name(scope)) ?? null;
      }
    },
    set(scope, ref) {
      try {
        if (ref)
          cookieStorage.setItem(name(scope), encodeURIComponent(JSON.stringify(ref)), options());
        else cookieStorage.removeItem(name(scope), options());
      } catch {
        if (ref) fallback.set(name(scope), ref);
        else fallback.delete(name(scope));
      }
    },
  };
}

export interface LocalCartRefStorageOptions {
  /** Storage key for a scope. Default `commerce_cart:<scope>`. */
  key?: (scope: string) => string;
  /** Default `globalThis.localStorage`. */
  storage?: Storage;
}

/**
 * Cart-ref storage in `localStorage`. On the server `get` returns `null` and `set` is a no-op,
 * so the first render has no cart (SSR-stable).
 */
export function localCartRefStorage(o: LocalCartRefStorageOptions = {}): CartRefStorage {
  const key = o.key ?? (scope => `commerce_cart:${scope}`);
  const store = (): Storage | undefined => {
    if (o.storage) return o.storage;
    if (isServer) return undefined;
    try {
      return globalThis.localStorage;
    } catch {
      return undefined;
    }
  };
  return {
    get(scope) {
      return parseCartRef(store()?.getItem(key(scope)));
    },
    set(scope, ref) {
      const s = store();
      if (!s) return;
      if (ref) s.setItem(key(scope), JSON.stringify(ref));
      else s.removeItem(key(scope));
    },
  };
}

/** In-memory cart-ref storage, for tests and per-request server use. */
export function memoryCartRefStorage(initial?: Record<string, CartRef>): CartRefStorage & {
  /** Snapshot of the stored refs by scope. */
  entries(): Record<string, CartRef>;
} {
  const map = new Map<string, CartRef>(Object.entries(initial ?? {}));
  return {
    get: scope => map.get(scope) ?? null,
    set(scope, ref) {
      if (ref) map.set(scope, ref);
      else map.delete(scope);
    },
    entries: () => Object.fromEntries(map),
  };
}

/** Sentinel ref used when a server handler owns the real ref (`makeRemoteAdapter`). */
export const SERVER_MANAGED_REF: CartRef = Object.freeze({
  adapter: "remote",
  v: 1,
  data: "server",
}) as CartRef;

/**
 * Storage for remote mode: the real ref lives in an httpOnly cookie owned by
 * `makeCommerceHandler`. `get` always returns a sentinel so the session always
 * "has" a cart and lets the server decide; `set` is a no-op.
 */
export function serverManagedCartRef(o: { adapter?: string } = {}): CartRefStorage {
  const ref: CartRef = o.adapter
    ? { adapter: o.adapter, v: 1, data: "server" }
    : SERVER_MANAGED_REF;
  return {
    get: () => ({ ...ref }),
    set: () => {},
  };
}
