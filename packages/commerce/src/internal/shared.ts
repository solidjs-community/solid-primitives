import type { SessionStore } from "../adapter.ts";
import { CommerceError } from "../errors.ts";
import type { CartRef, CartWarning, Market } from "../types.ts";

/** Tiny bounded FIFO cache to avoid unbounded module-level Map growth during long-lived SSR. */
export function createBoundedCache<K, V>(
  max: number,
): {
  get(key: K): V | undefined;
  set(key: K, value: V): void;
  has(key: K): boolean;
  delete(key: K): boolean;
  clear(): void;
} {
  const map = new Map<K, V>();
  return {
    get: key => map.get(key),
    has: key => map.has(key),
    delete: key => map.delete(key),
    set(key, value) {
      if (!map.has(key) && map.size >= max) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
      map.set(key, value);
    },
    clear: () => map.clear(),
  };
}

/** Case-insensitive comparison for discount / gift-card / currency codes. */
export const sameCode = (a: string, b: string): boolean => a.toUpperCase() === b.toUpperCase();

/** Emits a `currency-fallback` warning when the engine's cart currency differs from the requested market. */
export function currencyFallbackWarning(
  market: Market,
  actualCurrency: string | undefined,
): CartWarning | undefined {
  if (!market.currencyCode || !actualCurrency || sameCode(actualCurrency, market.currencyCode))
    return undefined;
  return {
    code: "currency-fallback",
    message: `Engine priced the cart in ${actualCurrency} instead of ${market.currencyCode}`,
  };
}

/** In-memory `SessionStore` for tests and non-persistent contexts. */
export function memorySession(): SessionStore {
  const map = new Map<string, string>();
  return {
    get: key => map.get(key),
    set(key, value) {
      if (value === undefined) map.delete(key);
      else map.set(key, value);
    },
  };
}

/** Sentinel `CartRef.data` when the server manages the real credential in an httpOnly cookie. */
export const SERVER_CART_REF_DATA = "server";

/** Non-secret placeholder `CartRef` sent to the browser in server-managed mode. */
export const serverCartRef = (adapter: string): CartRef => ({
  adapter,
  v: 1,
  data: SERVER_CART_REF_DATA,
});

/** Validates an unknown value as a v1 `CartRef`, returning a clean copy with no extra properties. */
export function normalizeCartRef(v: unknown): CartRef | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  if (typeof r.adapter !== "string" || !r.adapter || r.v !== 1 || typeof r.data !== "string")
    return null;
  return { adapter: r.adapter, v: 1, data: r.data };
}

const abortError = (): Error =>
  typeof DOMException !== "undefined"
    ? new DOMException("Aborted", "AbortError")
    : Object.assign(new Error("Aborted"), { name: "AbortError" });

/** Races a shared promise against a caller-specific `AbortSignal` without aborting the underlying work. */
export function raceSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason ?? abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      v => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      e => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

/** Validates a `CartRef` belongs to `adapterName` and returns its opaque `data` (or throws `invalid-input`). */
export function assertCartRef(
  ref: CartRef,
  adapterName: string,
  check?: (data: string) => boolean,
): string {
  if (
    !ref ||
    ref.adapter !== adapterName ||
    ref.v !== 1 ||
    !ref.data ||
    (check && !check(ref.data))
  )
    throw new CommerceError("invalid-input", `Invalid ${adapterName} cart ref`, { field: "ref" });
  return ref.data;
}
