import { getRequestEvent, isServer } from "@solidjs/web";
import type { CommerceAdapter, OpContext, SessionStore } from "../adapter.ts";
import { CommerceError, isCommerceError } from "../errors.ts";
import type {
  Cart,
  CartLine,
  CartRef,
  CartResult,
  CartWarning,
  CheckoutHandoff,
  CommerceRaw,
  ID,
  LineInput,
  LineUpdate,
  Market,
} from "../types.ts";
import { mergeWarnings, reconcileWarnings, type ReconcileRequest } from "./reconcile.ts";
import { marketScope, type CartRefStorage } from "./storage.ts";

export interface CartSessionOptions {
  /** Where the secret cart ref is persisted, per market scope. */
  storage: CartRefStorage;
  /** Current market. Read at the start of every operation. */
  market: () => Market;
  /** Server-side credential store passed to every adapter op as `ctx.session`. */
  session?: SessionStore;
  /**
   * Throw when created on the server outside a request (`getRequestEvent()` is undefined),
   * which would share one cart between requests. Default `false`.
   */
  scopeGuard?: boolean;
}

/** Every session mutation resolves to the server cart plus all warnings (adapter-reported and detected). */
export interface CartMutationResult<R extends CommerceRaw = CommerceRaw> {
  cart: Cart<R> | null;
  warnings: CartWarning[];
}

/**
 * Non-reactive cart engine. Holds all engine normalization: the serialized queue,
 * update coalescing, lazy creation, discount emulation, recovery and reconciliation.
 * The {@link CartRef} never leaves the session (only `Cart` objects are returned).
 */
export interface CartSession<R extends CommerceRaw = CommerceRaw> {
  /**
   * Current server cart for `market` (default: `options.market()` when the load starts), or `null`.
   * Serves a snapshot primed by the last mutation once, unless `fresh`. Reactive callers pass the
   * market they tracked: inside a transition (a market switch) `options.market()` can still return
   * the committed, previous market.
   */
  load(o?: { fresh?: boolean; market?: Market }): Promise<Cart<R> | null>;
  add(lines: LineInput[]): Promise<CartMutationResult<R>>;
  /** Queued (not started) updates are coalesced into one adapter call; the last quantity per line wins. */
  update(updates: LineUpdate[]): Promise<CartMutationResult<R>>;
  remove(ids: ID[]): Promise<CartMutationResult<R>>;
  applyDiscount(code: string): Promise<CartMutationResult<R>>;
  removeDiscount(code: string): Promise<CartMutationResult<R>>;
  addGiftCard(code: string): Promise<CartMutationResult<R>>;
  removeGiftCard(id: ID): Promise<CartMutationResult<R>>;
  /**
   * Move the cart to market `m` per `capabilities.cart.marketSwitch`. The caller must make
   * `options.market()` return `m` afterwards; the ref is stored under `m`'s scope.
   */
  setMarket(m: Market): Promise<CartMutationResult<R>>;
  /** Associate the cart with the logged-in customer (`attachCustomer`, or a refetch for `merge-on-login`). */
  attachCustomer(): Promise<CartMutationResult<R>>;
  /** Calls the adapter at call time, after queued mutations. Never cached (URLs may be single-use). */
  checkout(): Promise<CheckoutHandoff>;
  /** Last known cart from the newest completed operation. */
  peek(): Cart<R> | null;
  /** Called whenever `peek()` changes. Returns an unsubscribe function. */
  subscribe(fn: (cart: Cart<R> | null) => void): () => void;
  /** Rejects queued operations and aborts in-flight requests. */
  dispose(): void;
}

interface Job {
  kind: string;
  run: () => Promise<unknown>;
  resolve: (v: any) => void;
  reject: (e: unknown) => void;
  promise: Promise<any>;
  updates?: Map<ID, LineUpdate>;
}

const sameRef = (a: CartRef | null, b: CartRef | null): boolean =>
  !!a && !!b && a.adapter === b.adapter && a.data === b.data;

const sameCode = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const lineToInput = (l: CartLine): LineInput => {
  const input: LineInput = { merchandiseId: l.merchandiseId, quantity: l.quantity };
  if (l.attributes && Object.keys(l.attributes).length) input.attributes = { ...l.attributes };
  if (l.customizations && Object.keys(l.customizations).length)
    input.customizations = { ...l.customizations };
  return input;
};

function partialWarning(e: CommerceError): CartWarning {
  const w: CartWarning = {
    code: e.code === "out-of-stock" ? "out-of-stock" : "partial",
    message: e.message,
  };
  if (e.lineId) w.lineId = e.lineId;
  return w;
}

const disposedError = () => new CommerceError("disposed", "The cart session was disposed.");
const goneError = () => new CommerceError("cart-gone", "There is no cart.");

/**
 * Create a cart session over an adapter. Non-reactive and SSR/Node-safe; `createCart`
 * wires it into Solid.
 *
 * ```ts
 * const session = makeCartSession(adapter, { storage: cookieCartRefStorage(), market: () => market() });
 * const { cart, warnings } = await session.add([{ merchandiseId: "v1", quantity: 1 }]);
 * ```
 */
export function makeCartSession<R extends CommerceRaw = CommerceRaw>(
  adapter: CommerceAdapter<any, R>,
  options: CartSessionOptions,
): CartSession<R> {
  if (options.scopeGuard && isServer && !getRequestEvent())
    throw new Error(
      "[commerce] makeCartSession was created on the server outside a request; this would share one cart between requests.",
    );

  const caps = adapter.capabilities.cart;
  const { storage } = options;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : undefined;

  // ---- snapshot / peek ----------------------------------------------------
  let seq = 0;
  let appliedSeq = 0;
  let last: Cart<R> | null = null;
  let lastScope: string | undefined;
  let primed = false;
  const listeners = new Set<(cart: Cart<R> | null) => void>();

  /** Apply a result stamped with `s`. Older stamps are dropped. */
  function apply(s: number, scope: string, cart: Cart<R> | null, prime: boolean): boolean {
    if (s < appliedSeq) return false;
    appliedSeq = s;
    const changed = last !== cart || lastScope !== scope;
    last = cart;
    lastScope = scope;
    primed = prime;
    if (changed) for (const fn of listeners) fn(cart);
    return true;
  }

  const ctxFor = (market: Market): OpContext => {
    const ctx: OpContext = { market };
    if (options.session) ctx.session = options.session;
    if (controller) ctx.signal = controller.signal;
    return ctx;
  };

  function persist(scope: string, ref: CartRef | null) {
    if (ref === null ? storage.get(scope) !== null : !sameRef(storage.get(scope), ref))
      storage.set(scope, ref);
  }

  // ---- queue --------------------------------------------------------------
  let disposed = false;
  let pumping = false;
  const queue: Job[] = [];
  let idleWaiters: (() => void)[] = [];

  function enqueue<T>(kind: string, run: () => Promise<T>, init?: Partial<Job>): Job {
    if (disposed) throw disposedError();
    let resolve!: (v: any) => void, reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
    const job: Job = { kind, run, resolve, reject, promise, ...init };
    queue.push(job);
    if (!pumping) {
      pumping = true;
      // Start on a microtask so a synchronous burst of updates coalesces.
      void Promise.resolve().then(pump);
    }
    return job;
  }

  async function pump() {
    while (queue.length && !disposed) {
      const job = queue.shift()!;
      try {
        job.resolve(await job.run());
      } catch (e) {
        job.reject(e);
      }
    }
    pumping = false;
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const w of waiters) w();
  }

  const idle = (): Promise<void> =>
    pumping || queue.length ? new Promise(r => idleWaiters.push(r)) : Promise.resolve();

  // ---- core op execution ----------------------------------------------------
  interface Plan {
    scope: string;
    ctx: OpContext;
    op: (ref: CartRef) => Promise<CartResult<R>>;
    /** Creates a cart when there is none (adds only). Absent: a missing cart throws `cart-gone`. */
    create?: () => Promise<CartResult<R>>;
  }
  interface Executed {
    result: CartResult<R>;
    /** The result is a freshly created cart. */
    created: boolean;
  }

  function adopt(e: unknown, ref: CartRef | null): CartResult<R> {
    if (e instanceof CommerceError && e.partial) {
      const p = e.partial as CartResult<R>;
      return {
        cart: p.cart,
        ref: p.ref ?? (p.cart ? ref : null),
        warnings: [...p.warnings, partialWarning(e)],
      };
    }
    throw e;
  }

  async function createOrGone(plan: Plan): Promise<Executed> {
    if (!plan.create) throw goneError();
    let result: CartResult<R>;
    try {
      result = await plan.create();
    } catch (e) {
      result = adopt(e, null);
    }
    if (result.ref) persist(plan.scope, result.ref);
    return { result, created: true };
  }

  async function exec(plan: Plan): Promise<Executed> {
    const { scope, ctx } = plan;
    let ref = storage.get(scope);
    if (!ref) return createOrGone(plan);
    let conflictRetried = false;
    for (;;) {
      let result: CartResult<R>;
      try {
        result = await plan.op(ref);
      } catch (e) {
        if (
          isCommerceError(e, "conflict") &&
          caps.concurrency === "versioned" &&
          !conflictRetried
        ) {
          conflictRetried = true;
          const fresh = await adapter.cart.get(ref, ctx);
          if (!fresh.cart) {
            persist(scope, null);
            return createOrGone(plan);
          }
          if (fresh.ref) {
            persist(scope, fresh.ref);
            ref = fresh.ref;
          }
          continue;
        }
        if (isCommerceError(e, "cart-gone")) {
          // Recreate once (adds only); a second failure propagates.
          persist(scope, null);
          return createOrGone(plan);
        }
        result = adopt(e, ref);
      }
      if (!result.cart) {
        persist(scope, null);
        return createOrGone(plan);
      }
      persist(scope, result.ref ?? ref);
      return { result, created: false };
    }
  }

  const createCart = (lines: LineInput[], ctx: OpContext): Promise<CartResult<R>> =>
    adapter.cart.create && (caps.createEmpty || caps.identity === "ref")
      ? adapter.cart.create(lines, ctx)
      : adapter.cart.addLines(null, lines, ctx);

  async function getFor(scope: string, ctx: OpContext): Promise<CartResult<R>> {
    const ref = storage.get(scope);
    if (!ref) return { cart: null, ref: null, warnings: [] };
    const res = await adapter.cart.get(ref, ctx);
    if (sameRef(storage.get(scope), ref)) persist(scope, res.cart ? (res.ref ?? ref) : null);
    return res;
  }

  // ---- mutation wrapper -------------------------------------------------------
  interface StepState {
    scope: string;
    ctx: OpContext;
    market: Market;
    before: Cart<R> | null;
  }
  interface Outcome {
    result: CartResult<R>;
    request: ReconcileRequest;
    /** Warnings produced by the session or earlier steps. */
    warnings?: CartWarning[];
    /** Compare against an empty cart (a new cart was created). */
    created?: boolean;
    /** Scope the result belongs to (default: the current one). */
    scope?: string;
  }

  function mutation(
    kind: string,
    body: (st: StepState) => Promise<Outcome>,
    init?: Partial<Job>,
  ): Job {
    return enqueue(
      kind,
      async (): Promise<CartMutationResult<R>> => {
        const s = ++seq;
        const market = options.market();
        const scope = marketScope(market);
        const st: StepState = {
          scope,
          ctx: ctxFor(market),
          market,
          before: lastScope === scope ? last : null,
        };
        try {
          const out = await body(st);
          const reported = mergeWarnings(out.result.warnings, out.warnings ?? []);
          const detected = reconcileWarnings(
            out.request,
            out.created ? null : st.before,
            out.result.cart,
            reported,
          );
          apply(s, out.scope ?? scope, out.result.cart, true);
          return { cart: out.result.cart, warnings: mergeWarnings(reported, detected) };
        } catch (e) {
          if (isCommerceError(e, "cart-gone")) apply(s, scope, null, false);
          throw e;
        }
      },
      init,
    );
  }

  const run = (
    kind: string,
    body: (st: StepState) => Promise<Outcome>,
  ): Promise<CartMutationResult<R>> => mutation(kind, body).promise;

  /** Current cart for read-modify-write: the known snapshot, else a fetch. */
  async function current(st: StepState): Promise<Cart<R> | null> {
    if (st.before) return st.before;
    return (await getFor(st.scope, st.ctx)).cart;
  }

  /** Run several dependent steps, threading the latest result and collecting warnings. */
  async function steps(
    st: StepState,
    list: ((st: StepState) => Plan)[],
  ): Promise<{ result: CartResult<R>; warnings: CartWarning[]; created: boolean }> {
    let result: CartResult<R> | undefined;
    let created = false;
    const warnings: CartWarning[] = [];
    for (const [i, make] of list.entries()) {
      const ex = await exec(make(st));
      created ||= ex.created;
      if (i < list.length - 1) warnings.push(...ex.result.warnings);
      result = ex.result;
    }
    return { result: result!, warnings, created };
  }

  function discountsSupported(): void {
    if (caps.discounts.max <= 0)
      throw new CommerceError("unsupported", "This engine does not support discount codes.");
  }

  // ---- public API -------------------------------------------------------------
  const session: CartSession<R> = {
    async load(o) {
      const requested = o?.market;
      await idle();
      const market = requested ?? options.market();
      const scope = marketScope(market);
      if (!o?.fresh && primed && lastScope === scope) {
        primed = false;
        return last;
      }
      const s = ++seq;
      const res = await getFor(scope, ctxFor(market));
      if (apply(s, scope, res.cart, false)) return res.cart;
      return lastScope === scope ? last : res.cart;
    },

    add(lines) {
      if (!lines.length)
        return Promise.reject(new CommerceError("invalid-input", "No lines to add."));
      if (lines.some(l => !(l.quantity > 0)))
        return Promise.reject(
          new CommerceError("invalid-input", "Added quantities must be positive.", {
            field: "quantity",
          }),
        );
      return run("add", async st => {
        const ex = await exec({
          scope: st.scope,
          ctx: st.ctx,
          op: ref => adapter.cart.addLines(ref, lines, st.ctx),
          create: () => createCart(lines, st.ctx),
        });
        return { result: ex.result, created: ex.created, request: { kind: "add", lines } };
      });
    },

    update(updates) {
      if (disposed) return Promise.reject(disposedError());
      const tail = queue[queue.length - 1];
      if (tail && tail.kind === "update" && tail.updates) {
        for (const u of updates) tail.updates.set(u.id, { ...tail.updates.get(u.id), ...u });
        return tail.promise;
      }
      const map = new Map<ID, LineUpdate>(updates.map(u => [u.id, { ...u }]));
      return mutation(
        "update",
        async st => {
          const all = [...map.values()].map(u => ({ ...u, quantity: Math.max(0, u.quantity) }));
          const zeros = caps.zeroQuantity === "rejects" ? all.filter(u => u.quantity === 0) : [];
          const rest = all.filter(u => !zeros.includes(u));
          const plans: ((st: StepState) => Plan)[] = [];
          if (zeros.length)
            plans.push(st => ({
              scope: st.scope,
              ctx: st.ctx,
              op: ref =>
                adapter.cart.removeLines(
                  ref,
                  zeros.map(u => u.id),
                  st.ctx,
                ),
            }));
          if (rest.length)
            plans.push(st => ({
              scope: st.scope,
              ctx: st.ctx,
              op: ref => adapter.cart.updateLines(ref, rest, st.ctx),
            }));
          if (!plans.length)
            return {
              result: { cart: st.before, ref: null, warnings: [] },
              request: { kind: "other" },
            };
          const { result, warnings } = await steps(st, plans);
          return { result, warnings, request: { kind: "update", lines: all } };
        },
        { updates: map },
      ).promise;
    },

    remove(ids) {
      return run("remove", async st => {
        const ex = await exec({
          scope: st.scope,
          ctx: st.ctx,
          op: ref => adapter.cart.removeLines(ref, ids, st.ctx),
        });
        return { result: ex.result, request: { kind: "remove", ids } };
      });
    },

    applyDiscount(rawCode) {
      const code = rawCode.trim();
      if (!code)
        return Promise.reject(
          new CommerceError("invalid-input", "Empty discount code.", { field: "code" }),
        );
      return run("discount", async st => {
        discountsSupported();
        const { mode, max } = caps.discounts;
        const existing = ((await current(st))?.discountCodes ?? []).map(d => d.code);
        const warnings: CartWarning[] = [];
        const replaced = (old: string): CartWarning => ({
          code: "discount-replaced",
          message: `Discount code "${old}" was replaced by "${code}".`,
          discountCode: old,
        });
        const already = existing.some(c => sameCode(c, code));
        const others = existing.filter(c => !sameCode(c, code));
        // Oldest codes that must go to make room (only when `code` is new).
        const evict = already ? [] : others.slice(0, Math.max(0, others.length + 1 - max));
        warnings.push(...evict.map(replaced));
        let res: { result: CartResult<R>; warnings: CartWarning[] };
        if (mode === "replace") {
          const codes = already ? existing : [...others.filter(c => !evict.includes(c)), code];
          res = await steps(st, [
            st => ({
              scope: st.scope,
              ctx: st.ctx,
              op: ref => adapter.cart.setDiscountCodes!(ref, codes, st.ctx),
            }),
          ]);
        } else {
          res = await steps(st, [
            ...evict.map(old => (st: StepState) => ({
              scope: st.scope,
              ctx: st.ctx,
              op: (ref: CartRef) => adapter.cart.removeDiscountCode!(ref, old, st.ctx),
            })),
            st => ({
              scope: st.scope,
              ctx: st.ctx,
              op: ref => adapter.cart.addDiscountCode!(ref, code, st.ctx),
            }),
          ]);
        }
        return {
          result: res.result,
          warnings: [...warnings, ...res.warnings],
          request: { kind: "discount", codes: [code] },
        };
      });
    },

    removeDiscount(rawCode) {
      const code = rawCode.trim();
      return run("discount", async st => {
        discountsSupported();
        const existing = ((await current(st))?.discountCodes ?? []).map(d => d.code);
        const match = existing.find(c => sameCode(c, code)) ?? code;
        const ex =
          caps.discounts.mode === "replace"
            ? await exec({
                scope: st.scope,
                ctx: st.ctx,
                op: ref =>
                  adapter.cart.setDiscountCodes!(
                    ref,
                    existing.filter(c => !sameCode(c, code)),
                    st.ctx,
                  ),
              })
            : await exec({
                scope: st.scope,
                ctx: st.ctx,
                op: ref => adapter.cart.removeDiscountCode!(ref, match, st.ctx),
              });
        return { result: ex.result, request: { kind: "other" } };
      });
    },

    addGiftCard(code) {
      return run("gift-card", async st => {
        if (!caps.giftCards || !adapter.cart.addGiftCard)
          throw new CommerceError("unsupported", "This engine does not support gift cards.");
        const ex = await exec({
          scope: st.scope,
          ctx: st.ctx,
          op: ref => adapter.cart.addGiftCard!(ref, code, st.ctx),
        });
        return { result: ex.result, request: { kind: "other" } };
      });
    },

    removeGiftCard(id) {
      return run("gift-card", async st => {
        if (!caps.giftCards || !adapter.cart.removeGiftCard)
          throw new CommerceError("unsupported", "This engine does not support gift cards.");
        const ex = await exec({
          scope: st.scope,
          ctx: st.ctx,
          op: ref => adapter.cart.removeGiftCard!(ref, id, st.ctx),
        });
        return { result: ex.result, request: { kind: "other" } };
      });
    },

    attachCustomer() {
      return run("attach-customer", async st => {
        const ex = await exec({
          scope: st.scope,
          ctx: st.ctx,
          op: ref =>
            adapter.cart.attachCustomer
              ? adapter.cart.attachCustomer(ref, st.ctx)
              : adapter.cart.get(ref, st.ctx),
        });
        return { result: ex.result, request: { kind: "other" } };
      });
    },

    setMarket(m) {
      return run("market", async st => {
        const oldScope = st.scope;
        const newScope = marketScope(m);
        const newCtx = ctxFor(m);
        const warnings: CartWarning[] = [];
        if (newScope === oldScope)
          return {
            result: await getFor(newScope, newCtx),
            request: { kind: "other" },
            scope: newScope,
          };

        if (caps.marketSwitch === "in-place" && adapter.cart.setMarket) {
          if (!storage.get(oldScope))
            return {
              result: await getFor(newScope, newCtx),
              request: { kind: "other" },
              scope: newScope,
            };
          let result: CartResult<R>;
          try {
            result = (
              await exec({
                scope: oldScope,
                ctx: newCtx,
                op: ref => adapter.cart.setMarket!(ref, m, newCtx),
              })
            ).result;
          } catch (e) {
            if (!isCommerceError(e, "cart-gone")) throw e;
            return {
              result: await getFor(newScope, newCtx),
              request: { kind: "other" },
              scope: newScope,
            };
          }
          // The same cart moved: re-key its (possibly new) ref to the new scope.
          persist(newScope, storage.get(oldScope));
          persist(oldScope, null);
          const cart = result.cart;
          if (
            cart &&
            m.currencyCode &&
            cart.currencyCode.toUpperCase() !== m.currencyCode.toUpperCase()
          )
            warnings.push({
              code: "currency-fallback",
              message: `The cart uses ${cart.currencyCode}; ${m.currencyCode.toUpperCase()} is not available in this market.`,
            });
          const dropped = (st.before?.discountCodes ?? []).filter(
            d => !cart?.discountCodes.some(c => sameCode(c.code, d.code)),
          );
          if (dropped.length)
            warnings.push({
              code: "discounts-dropped",
              message: `Discount codes removed by the market switch: ${dropped.map(d => d.code).join(", ")}.`,
            });
          return { result, warnings, request: { kind: "other" }, scope: newScope };
        }

        if (caps.marketSwitch === "replace") {
          const old = await getFor(oldScope, st.ctx);
          const oldCart = old.cart;
          if (!oldCart || !oldCart.lines.length)
            return {
              result: await getFor(newScope, newCtx),
              request: { kind: "other" },
              scope: newScope,
            };
          const replay: LineInput[] = [];
          for (const line of oldCart.lines) {
            if (line.parentLineId)
              warnings.push({
                code: "line-not-replayed",
                message: `"${line.title}" is part of another line and was not moved to the new market.`,
                lineId: line.id,
              });
            else replay.push(lineToInput(line));
          }
          const failed = new Set<ID>();
          let result: CartResult<R> | null = null;
          try {
            result = await createCart(replay, newCtx);
          } catch (e) {
            if (e instanceof CommerceError && e.partial) result = adopt(e, null);
            else {
              // Replay one line at a time so one unavailable item does not lose the rest.
              for (const input of replay) {
                try {
                  result = result?.ref
                    ? await adapter.cart.addLines(result.ref, [input], newCtx)
                    : await createCart([input], newCtx);
                } catch (err) {
                  if (err instanceof CommerceError && err.partial)
                    result = adopt(err, result?.ref ?? null);
                  else {
                    failed.add(input.merchandiseId);
                    warnings.push({
                      code: "line-not-replayed",
                      message: `${input.merchandiseId} could not be added in the new market${err instanceof Error ? `: ${err.message}` : "."}`,
                    });
                  }
                }
              }
            }
          }
          // Nothing could be replayed: fall back to whatever cart the new scope already has.
          if (!result?.cart)
            result = { ...(await getFor(newScope, newCtx)), warnings: result?.warnings ?? [] };
          const newCart = result.cart;
          const present = replay.filter(i =>
            newCart?.lines.some(l => l.merchandiseId === i.merchandiseId),
          );
          for (const input of replay)
            if (!failed.has(input.merchandiseId) && !present.includes(input))
              warnings.push({
                code: "line-not-replayed",
                message: `${input.merchandiseId} is not available in the new market.`,
              });
          if (oldCart.discountCodes.length)
            warnings.push({
              code: "discounts-dropped",
              message: `Discount codes were not carried over to the new market: ${oldCart.discountCodes.map(d => d.code).join(", ")}.`,
            });
          if (oldCart.giftCards?.length)
            warnings.push({
              code: "gift-cards-dropped",
              message: "Gift cards were not carried over to the new market.",
            });
          // Old ref stays under the old scope; the new cart is stored under the new one.
          if (result.ref) storage.set(newScope, result.ref);
          return {
            result,
            warnings,
            created: true,
            request: { kind: "add", lines: present },
            scope: newScope,
          };
        }

        // "none" (or in-place without the op): just re-key to the new scope.
        return {
          result: await getFor(newScope, newCtx),
          request: { kind: "other" },
          scope: newScope,
        };
      });
    },

    checkout() {
      if (disposed) return Promise.reject(disposedError());
      return enqueue("checkout", async () => {
        const market = options.market();
        const scope = marketScope(market);
        const ref = storage.get(scope);
        if (!ref) throw goneError();
        try {
          return await adapter.cart.checkout(ref, ctxFor(market));
        } catch (e) {
          if (isCommerceError(e, "cart-gone")) {
            persist(scope, null);
            apply(++seq, scope, null, false);
          }
          throw e;
        }
      }).promise as Promise<CheckoutHandoff>;
    },

    peek: () => last,

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      controller?.abort();
      for (const job of queue.splice(0)) job.reject(disposedError());
      listeners.clear();
    },
  };

  // Mutations called after dispose reject instead of throwing synchronously.
  for (const key of [
    "add",
    "remove",
    "applyDiscount",
    "removeDiscount",
    "addGiftCard",
    "removeGiftCard",
    "setMarket",
    "attachCustomer",
  ] as const) {
    const fn = session[key] as (...a: any[]) => Promise<CartMutationResult<R>>;
    (session as any)[key] = (...args: any[]) =>
      disposed ? Promise.reject(disposedError()) : fn(...args);
  }

  return session;
}
