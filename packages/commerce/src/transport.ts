import {
  COMMERCE_OPS,
  READ_OPS,
  getOp,
  type Capabilities,
  type CommerceAdapter,
  type CommerceOp,
  type OpContext,
  type SessionStore,
} from "./adapter.ts";
import { CommerceError, type CommerceErrorCode } from "./errors.ts";
import type { CartRef, CartResult, ID, Market } from "./types.ts";

/**
 * Client → server bridge. Usually a single SolidStart `"use server"` function or
 * TanStack `createServerFn` that calls a {@link makeCommerceHandler} handler.
 *
 * The payload is plain data: no `AbortSignal`, no `Request`, no session.
 */
export type CommerceTransport = (
  op: CommerceOp,
  payload: { args: unknown[]; market: Market },
) => Promise<unknown>;

/** Server-side entry point returned by {@link makeCommerceHandler}. */
export type CommerceHandler = (
  op: CommerceOp,
  payload: unknown,
  request?: Request,
) => Promise<unknown>;

/** A `CommerceError` flattened for the wire. Thrown by the handler, rehydrated by the remote adapter. */
export interface SerializedCommerceError {
  __commerceError: true;
  code: CommerceErrorCode;
  message: string;
  field?: string;
  lineId?: ID;
  engineCode?: string;
  retryable: boolean;
  partial?: CartResult;
}

export interface CommerceHandlerOptions {
  /**
   * Ops the client may call. Default-deny: anything else throws `unsupported`.
   * `"all-cart-and-read"` = every `cart.*` op plus {@link READ_OPS}.
   */
  allow: readonly CommerceOp[] | "all-cart-and-read";
  /** Builds the server session (usually httpOnly cookies) for a request. */
  session?: (request?: Request) => SessionStore;
  /** Per-op argument validators. Throw to reject (non-`CommerceError`s become `invalid-input`). */
  validate?: Partial<Record<CommerceOp, (args: unknown[]) => void>>;
  /**
   * Server-managed ref mode. The real `CartRef` lives only in the session; client-sent
   * refs are ignored and responses carry the sentinel `{ adapter, v: 1, data: "server" }`.
   * Requires `session`.
   */
  cartRef?: {
    get(session: SessionStore, market: Market): CartRef | null;
    set(session: SessionStore, ref: CartRef | null, market: Market): void;
  };
  /** Send non-`CommerceError` messages to the client. Keep `false` in production. Default `false`. */
  exposeErrors?: boolean;
  /** Called with every failure before it is serialized (logging hook). */
  onError?: (error: unknown, op: string) => void;
}

/** Sentinel data of a server-managed cart ref. */
export const SERVER_CART_REF_DATA = "server";

/** The placeholder ref a client sees when the handler owns the real ref. */
export const serverCartRef = (adapter: string): CartRef => ({
  adapter,
  v: 1,
  data: SERVER_CART_REF_DATA,
});

/** Number of non-ctx arguments each op takes; extra client args are dropped. */
const ARITY: Record<CommerceOp, number> = {
  "cart.get": 1,
  "cart.create": 1,
  "cart.addLines": 2,
  "cart.updateLines": 2,
  "cart.removeLines": 2,
  "cart.setDiscountCodes": 2,
  "cart.addDiscountCode": 2,
  "cart.removeDiscountCode": 2,
  "cart.addGiftCard": 2,
  "cart.removeGiftCard": 2,
  "cart.setMarket": 2,
  "cart.attachCustomer": 1,
  "cart.checkout": 1,
  "product.get": 1,
  "product.resolveVariant": 2,
  "catalog.query": 1,
  "catalog.dimensions": 0,
  "catalog.predictive": 1,
  "markets.list": 0,
  "customer.login": 1,
  "customer.completeLogin": 1,
  "customer.register": 1,
  "customer.logout": 0,
  "customer.get": 0,
  "wishlist.list": 0,
  "wishlist.add": 1,
  "wishlist.remove": 2,
  "wishlist.merge": 1,
};

const OP_SET: ReadonlySet<string> = new Set(COMMERCE_OPS);
const isCartOp = (op: CommerceOp) => op.startsWith("cart.");
/** Cart ops whose first argument is a `CartRef`. */
const takesRef = (op: CommerceOp) => isCartOp(op) && op !== "cart.create";
/** Cart ops that resolve a `CartResult` (everything but checkout). */
const returnsCartResult = (op: CommerceOp) => isCartOp(op) && op !== "cart.checkout";

const MARKET_KEYS = ["country", "language", "currencyCode", "channel"] as const;

function sanitizeMarket(input: unknown): Market {
  if (input == null) return {};
  if (typeof input !== "object") throw new CommerceError("invalid-input", "Invalid market");
  const market: Market = {};
  for (const key of MARKET_KEYS) {
    const value = (input as Record<string, unknown>)[key];
    if (value === undefined) continue;
    if (typeof value !== "string")
      throw new CommerceError("invalid-input", `Invalid market.${key}`);
    market[key] = value;
  }
  return market;
}

const isCartRef = (v: unknown): v is CartRef =>
  !!v &&
  typeof v === "object" &&
  typeof (v as CartRef).adapter === "string" &&
  (v as CartRef).v === 1 &&
  typeof (v as CartRef).data === "string";

const isSerialized = (e: unknown): e is SerializedCommerceError =>
  !!e && typeof e === "object" && (e as SerializedCommerceError).__commerceError === true;

function memorySession(): SessionStore {
  const map = new Map<string, string>();
  return {
    get: key => map.get(key),
    set: (key, value) => void (value === undefined ? map.delete(key) : map.set(key, value)),
  };
}

/**
 * Runs an adapter on the server behind a single server function. The client talks to
 * it through {@link makeRemoteAdapter}.
 *
 * - Default-deny `allow` list; unknown or disallowed ops throw `unsupported`.
 * - The `OpContext` (market, session) is built here; client-sent session/signal is never trusted.
 * - Errors are thrown as {@link SerializedCommerceError} plain objects.
 * - With `cartRef`, the real cart ref never leaves the server.
 *
 * ```ts
 * // SolidStart: src/lib/commerce.server.ts
 * const handler = makeCommerceHandler(shopifyAdapter({ ... }), {
 *   allow: "all-cart-and-read",
 *   session: () => cookieSession(getRequestEvent()!),
 *   cartRef: { get: s => parseRef(s.get("cart")), set: (s, r) => s.set("cart", r && JSON.stringify(r), { httpOnly: true }) },
 * });
 * export async function commerceFn(op: CommerceOp, payload: { args: unknown[]; market: Market }) {
 *   "use server";
 *   return handler(op, payload, getRequestEvent()?.request);
 * }
 *
 * // TanStack Start
 * export const commerceFn = createServerFn({ method: "POST" })
 *   .validator((d: { op: CommerceOp; payload: unknown }) => d)
 *   .handler(({ data }) => handler(data.op, data.payload, getWebRequest()));
 *
 * // client
 * const adapter = makeRemoteAdapter(shopifyCapabilities, commerceFn);
 * // TanStack: makeRemoteAdapter(caps, (op, payload) => commerceFn({ data: { op, payload } }))
 * ```
 *
 * @experimental
 */
export function makeCommerceHandler(
  adapter: CommerceAdapter,
  o: CommerceHandlerOptions,
): CommerceHandler {
  if (o.cartRef && !o.session)
    throw new Error("[commerce] makeCommerceHandler: `cartRef` requires a `session` option");

  const allowed: ReadonlySet<string> = new Set(
    o.allow === "all-cart-and-read"
      ? [...COMMERCE_OPS.filter(op => op.startsWith("cart.")), ...READ_OPS]
      : o.allow,
  );

  return async (op, payload, request) => {
    let session: SessionStore | undefined;
    let market: Market = {};
    const managed = o.cartRef;

    const exposeRef = (result: CartResult): CartResult => {
      if (!managed || !result || typeof result !== "object" || !("ref" in result)) return result;
      // Without a session there is nowhere to keep the ref; never fall back to sending it.
      if (session) managed.set(session, result.ref, market);
      return { ...result, ref: result.ref ? serverCartRef(adapter.name) : null };
    };

    try {
      if (typeof op !== "string" || !OP_SET.has(op) || !allowed.has(op))
        throw new CommerceError("unsupported", `Operation not allowed: ${String(op).slice(0, 64)}`);
      const fn = getOp(adapter, op);
      if (!fn) throw new CommerceError("unsupported", `Adapter does not implement ${op}`);

      const p = (payload ?? {}) as { args?: unknown; market?: unknown };
      if (typeof p !== "object" || (p.args !== undefined && !Array.isArray(p.args)))
        throw new CommerceError("invalid-input", "Invalid payload");
      market = sanitizeMarket(p.market);

      const arity = ARITY[op];
      const args: unknown[] = Array.from(
        { length: arity },
        (_, i) => (p.args as unknown[] | undefined)?.[i],
      );

      const validator = o.validate?.[op];
      if (validator) {
        try {
          validator(args);
        } catch (e) {
          if (e instanceof CommerceError) throw e;
          throw new CommerceError(
            "invalid-input",
            e instanceof Error ? e.message : "Invalid arguments",
          );
        }
      }

      session = o.session ? o.session(request) : memorySession();

      if (takesRef(op)) {
        if (managed) {
          const ref = managed.get(session, market);
          // cart.get / cart.addLines accept a null ref; everything else needs a cart.
          if (!ref && op !== "cart.get" && op !== "cart.addLines")
            throw new CommerceError("cart-gone", "No cart");
          args[0] = ref ?? null;
        } else if (args[0] != null && !isCartRef(args[0]))
          throw new CommerceError("invalid-input", "Invalid cart ref", { field: "ref" });
        else args[0] = args[0] ?? null;
      }

      if (op === "customer.completeLogin" && !(args[0] instanceof URLSearchParams)) {
        if (typeof args[0] !== "string")
          throw new CommerceError("invalid-input", "Invalid login callback params");
        args[0] = new URLSearchParams(args[0]);
      }

      const ctx: OpContext | Omit<OpContext, "market"> =
        op === "markets.list" ? { session } : { market, session };
      const result = await fn(...args, ctx);
      return returnsCartResult(op) ? exposeRef(result as CartResult) : result;
    } catch (e) {
      o.onError?.(e, String(op));
      if (e instanceof CommerceError) {
        let partial: CartResult | undefined;
        if (e.partial) {
          try {
            partial = exposeRef(e.partial);
          } catch {
            partial = undefined;
          }
        }
        throw {
          __commerceError: true,
          code: e.code,
          message: e.message,
          field: e.field,
          lineId: e.lineId,
          engineCode: e.engineCode,
          retryable: e.retryable,
          partial,
        } satisfies SerializedCommerceError;
      }
      throw {
        __commerceError: true,
        code: "engine",
        message: o.exposeErrors && e instanceof Error ? e.message : "Commerce operation failed",
        retryable: false,
      } satisfies SerializedCommerceError;
    }
  };
}

function rehydrate(e: SerializedCommerceError): CommerceError {
  return new CommerceError(e.code, e.message, {
    field: e.field,
    lineId: e.lineId,
    engineCode: e.engineCode,
    retryable: e.retryable,
    partial: e.partial,
  });
}

/**
 * Client-side adapter that forwards every op over a {@link CommerceTransport} to a
 * {@link makeCommerceHandler} on the server. Only the optional ops the capabilities
 * imply are present, so it passes `checkCapabilities`.
 *
 * `AbortSignal` and session never cross the wire: an aborted signal rejects locally,
 * the server call runs to completion. Serialized errors become `CommerceError`s;
 * other transport failures become retryable `transport` errors.
 *
 * @experimental
 */
export function makeRemoteAdapter<C extends Capabilities>(
  capabilities: C,
  transport: CommerceTransport,
  name = "remote",
): CommerceAdapter<C> {
  const call = async (
    op: CommerceOp,
    args: unknown[],
    ctx: { market?: Market; signal?: AbortSignal },
  ) => {
    const { signal } = ctx;
    signal?.throwIfAborted();
    const payload = { args, market: { ...(ctx.market ?? {}) } };
    const request = (async () => {
      let result: unknown;
      try {
        result = await transport(op, payload);
      } catch (e) {
        if (isSerialized(e)) throw rehydrate(e);
        if (e instanceof CommerceError) throw e;
        throw new CommerceError("transport", e instanceof Error ? e.message : "Transport failed", {
          cause: e,
        });
      }
      if (isSerialized(result)) throw rehydrate(result);
      return result;
    })();
    if (!signal) return request;
    return new Promise<any>((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      request.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
    });
  };

  // `fwd(op, n)`: an op taking `n` args followed by ctx.
  const fwd =
    (op: CommerceOp, n: number) =>
    (...a: any[]): Promise<any> =>
      call(op, a.slice(0, n), (a[n] ?? {}) as OpContext);

  const c = capabilities;
  const cart: CommerceAdapter["cart"] = {
    get: fwd("cart.get", 1),
    addLines: fwd("cart.addLines", 2),
    updateLines: fwd("cart.updateLines", 2),
    removeLines: fwd("cart.removeLines", 2),
    checkout: fwd("cart.checkout", 1),
  };
  if (c.cart.createEmpty || c.cart.identity === "ref" || c.cart.marketSwitch === "replace")
    cart.create = fwd("cart.create", 1);
  if (c.cart.discounts.max > 0) {
    if (c.cart.discounts.mode === "replace")
      cart.setDiscountCodes = fwd("cart.setDiscountCodes", 2);
    else {
      cart.addDiscountCode = fwd("cart.addDiscountCode", 2);
      cart.removeDiscountCode = fwd("cart.removeDiscountCode", 2);
    }
  }
  if (c.cart.giftCards) {
    cart.addGiftCard = fwd("cart.addGiftCard", 2);
    cart.removeGiftCard = fwd("cart.removeGiftCard", 2);
  }
  if (c.cart.marketSwitch === "in-place") cart.setMarket = fwd("cart.setMarket", 2);
  if (c.customer && c.customer.cartAssociation === "explicit")
    cart.attachCustomer = fwd("cart.attachCustomer", 1);

  const product: CommerceAdapter["product"] = { get: fwd("product.get", 1) };
  if (c.product.variantResolution === "server")
    product.resolveVariant = fwd("product.resolveVariant", 2);

  const catalog: CommerceAdapter["catalog"] = {
    query: fwd("catalog.query", 1),
    // Optional on every engine; the server rejects with `unsupported` if absent.
    dimensions: fwd("catalog.dimensions", 0),
  };
  if (c.catalog.predictive) catalog.predictive = fwd("catalog.predictive", 1);

  const adapter: CommerceAdapter = { name, capabilities: c, cart, product, catalog };

  if (c.markets === "list") adapter.markets = { list: fwd("markets.list", 0) };

  if (c.customer) {
    const customer: NonNullable<CommerceAdapter["customer"]> = {
      login: fwd("customer.login", 1),
      logout: fwd("customer.logout", 0),
      get: fwd("customer.get", 0),
    };
    if (c.customer.login.includes("redirect"))
      // URLSearchParams is not wire-safe; send the query string.
      customer.completeLogin = (params, ctx) =>
        call("customer.completeLogin", [params.toString()], ctx);
    if (c.customer.register) customer.register = fwd("customer.register", 1);
    adapter.customer = customer;
  }

  if (c.wishlist)
    adapter.wishlist = {
      list: fwd("wishlist.list", 0),
      add: fwd("wishlist.add", 1),
      remove: fwd("wishlist.remove", 2),
      merge: fwd("wishlist.merge", 1),
    };

  return adapter as CommerceAdapter<C>;
}
