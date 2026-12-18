import {
  action,
  affects,
  createEffect,
  createMemo,
  createOptimistic,
  createOptimisticStore,
  createSignal,
  isHydrating,
  isPending,
  onCleanup,
  refresh,
  untrack,
  type Accessor,
  type Store,
} from "solid-js";
import { isServer } from "@solidjs/web";
import { afterHydration } from "@solid-primitives/utils";
import type { Capabilities } from "../adapter.ts";
import { CommerceError, isCommerceError } from "../errors.ts";
import type {
  Cart,
  CartLine,
  CartTotals,
  CartWarning,
  CheckoutHandoff,
  DiscountCode,
  GiftCard,
  ID,
  LineInput,
  Market,
} from "../types.ts";
import {
  applyPendingLineOp,
  isOptimisticId,
  makeOptimisticId,
  sameLineKey,
  type PendingLineOp,
} from "./project.ts";
import type { CartMutationResult, CartSession } from "./session.ts";
import { marketScope, type CartRefStorage } from "./storage.ts";

export interface CreateCartOptions {
  /** The non-reactive cart engine (see `makeCartSession`). Not disposed by `createCart`. */
  session: CartSession;
  /** Current market. The cart re-keys when its scope changes. */
  market: Accessor<Market>;
  /** Adapter capabilities (`cart.lineMerge` drives the optimistic projection). */
  capabilities: Capabilities;
  /**
   * The ref storage the session uses. Only consulted to decide whether the server can load the
   * cart (a ref readable from the request cookie) and whether the client must load after hydration.
   * Without it the server always renders `null`.
   */
  storage?: CartRefStorage;
}

export interface CheckoutOptions {
  /** Navigate with `location.assign` for a `redirect`/`embedded` handoff. Default `true`. */
  navigate?: boolean;
}

/** Reactive cart. All money comes from the server; only line presence/quantity is optimistic. */
export interface CartApi {
  /** Server cart (async; `null` when there is none). Never holds the secret ref. */
  cart: Accessor<Cart | null>;
  /** Lines with optimistic adds/updates/removes applied. Optimistic lines have `optimistic:<n>` ids and no `cost`. */
  lines: Store<CartLine[]>;
  /** Sum of the (optimistic) line quantities. */
  count: Accessor<number>;
  /** Server totals. Pending (see `isCostPending`) while a mutation is in flight. */
  totals: Accessor<CartTotals | undefined>;
  discountCodes: Accessor<DiscountCode[]>;
  giftCards: Accessor<GiftCard[]>;
  /** Warnings from the last successful mutation. */
  warnings: Accessor<CartWarning[]>;
  /** `true` once the first cart answer has landed (client only). */
  ready: Accessor<boolean>;
  isLinePending(id: ID): boolean;
  /** `true` while a mutation that changes cost is in flight. */
  isCostPending(): boolean;
  /** Last error for a line id (update/remove) or merchandise id (add). Cleared by the next mutation of it. */
  lineError(id: ID): CommerceError | undefined;
  add(input: LineInput | LineInput[], preview?: Partial<CartLine>): Promise<CartMutationResult>;
  updateQuantity(id: ID, quantity: number): Promise<CartMutationResult>;
  remove(id: ID): Promise<CartMutationResult>;
  applyDiscount(code: string): Promise<CartMutationResult>;
  removeDiscount(code: string): Promise<CartMutationResult>;
  addGiftCard(code: string): Promise<CartMutationResult>;
  removeGiftCard(id: ID): Promise<CartMutationResult>;
  /** Fetches the handoff at call time (after queued mutations). Client only. */
  checkout(o?: CheckoutOptions): Promise<CheckoutHandoff>;
  /** Silently re-reads the cart (e.g. after a login changed it). */
  refresh(): void;
  /** Mark the cart as changing. Call only inside an `action()`. */
  affects(): void;
  /**
   * Hold new mutations in the outbox until `work` settles and the cart has re-keyed to the
   * current market (used by market switches and logins). Returns `work`'s result.
   */
  holdActions<T>(work: () => Promise<T>): Promise<T>;
}

const EMPTY_DISCOUNTS: DiscountCode[] = Object.freeze([]) as unknown as DiscountCode[];
const EMPTY_GIFT_CARDS: GiftCard[] = Object.freeze([]) as unknown as GiftCard[];

const toCommerceError = (e: unknown): CommerceError =>
  e instanceof CommerceError
    ? e
    : new CommerceError("engine", e instanceof Error ? e.message : String(e), { cause: e });

/**
 * Reactive cart over a {@link CartSession}.
 *
 * - `cart` is an async memo over `session.load()`, keyed on the market scope.
 * - `lines` is an optimistic store derived from it; every mutation is an `action()` that
 *   declares `affects(cart)`, projects lines, awaits the session and `refresh`es the cart
 *   (served from the session's primed snapshot, so no extra request).
 * - Mutations called before the first answer, or while the cart re-keys (market switch),
 *   wait in an outbox so no optimistic write lands on a loading source.
 * - SSR: the server loads only when the ref is readable from the request (cookie storage);
 *   otherwise it renders `null` and the client loads after hydration. Mutations reject on the server.
 *
 * ```ts
 * const cart = createCart({ session, market, capabilities: adapter.capabilities, storage });
 * <button onClick={() => cart.add({ merchandiseId: variant.id, quantity: 1 })}>Add</button>
 * ```
 */
export function createCart(o: CreateCartOptions): CartApi {
  const { session, market, storage } = o;
  const caps = o.capabilities.cart;

  // ---- server truth -------------------------------------------------------
  const cart = createMemo<Cart | null>(
    () => {
      // Load for the market this computation tracked. The session's own market getter reads the
      // committed value, which during a market switch is still the previous market.
      const m = market();
      const scope = marketScope(m);
      const controller = typeof AbortController !== "undefined" ? new AbortController() : undefined;
      if (controller) onCleanup(() => controller.abort());
      const loadOpts = controller ? { market: m, signal: controller.signal } : { market: m };
      // No ref readable on the server: an SSR-stable `null` (the client loads after hydration).
      if (isServer) return storage?.get(scope) ? session.load(loadOpts) : null;
      // The server rendered `null` (a loaded cart would have been adopted without computing).
      if (isHydrating()) return null;
      return session.load(loadOpts);
    },
    { name: "commerce.cart" },
  );

  const [lines, setLines] = createOptimisticStore<CartLine[]>(() => cart()?.lines ?? [], [], {
    key: "id",
    name: "commerce.cart.lines",
  });
  const [pending, setPending] = createOptimistic<Set<ID>>(new Set());
  const [warnings, setWarnings] = createSignal<CartWarning[]>([]);
  const [errors, setErrors] = createSignal<ReadonlyMap<ID, CommerceError>>(new Map());
  const [ready, setReady] = createSignal(false);

  const count = createMemo(() => {
    let n = 0;
    for (const line of lines) n += line.quantity;
    return n;
  });
  const totals: Accessor<CartTotals | undefined> = () => cart()?.totals;
  const discountCodes: Accessor<DiscountCode[]> = () => cart()?.discountCodes ?? EMPTY_DISCOUNTS;
  const giftCards: Accessor<GiftCard[]> = () => cart()?.giftCards ?? EMPTY_GIFT_CARDS;

  // ---- outbox gate ----------------------------------------------------------
  let landedScope: string | undefined;
  let loadFailed = false;
  let holds = 0;
  const waiters: (() => void)[] = [];

  const gated = (): boolean =>
    holds > 0 ||
    (!loadFailed && (landedScope === undefined || landedScope !== marketScope(untrack(market))));

  function pump() {
    if (gated()) return;
    for (const w of waiters.splice(0)) w();
  }
  /** Resolves when mutations may run (in call order). */
  const whenOpen = (): Promise<void> =>
    !waiters.length && !gated()
      ? Promise.resolve()
      : new Promise<void>(resolve => waiters.push(resolve));

  if (!isServer) {
    createEffect(
      () => [cart(), marketScope(market())] as const,
      {
        effect: ([, scope]) => {
          landedScope = scope;
          loadFailed = false;
          setReady(true);
          queueMicrotask(pump);
        },
        error: () => {
          // Let queued mutations run (without an optimistic overlay) so they can recover the cart.
          loadFailed = true;
          queueMicrotask(pump);
        },
      },
      // Client-only: takes no hydration id, so later server-created nodes keep theirs.
      { transparent: true },
    );
    // The server rendered `null` but this browser holds a ref (localStorage, or a cookie the
    // server could not read): load once hydration is done. A bare refresh never flips to pending.
    if (isHydrating())
      afterHydration(() => {
        let current: Cart | null | undefined;
        try {
          current = untrack(cart);
        } catch {
          return;
        }
        if (current === null && (!storage || storage.get(marketScope(untrack(market)))))
          refresh(cart);
      });
  }

  // ---- helpers ----------------------------------------------------------------
  const setError = (keys: ID[], error: CommerceError | undefined) =>
    setErrors(prev => {
      const next = new Map(prev);
      for (const k of keys) error ? next.set(k, error) : next.delete(k);
      return next;
    });
  const addPending = (ids: ID[]) => setPending(s => new Set([...s, ...ids]));

  /** Optimistic writes are only safe once the source has answered for the current scope. */
  const canOverlay = () => !loadFailed && landedScope !== undefined;

  /** Temp line id → the confirmed server line id (resolved when the add settles). */
  const confirmed = new Map<ID, Promise<ID | undefined>>();
  const confirmedTimers = new Set<ReturnType<typeof setTimeout>>();
  onCleanup(() => {
    for (const timer of confirmedTimers) clearTimeout(timer);
    confirmedTimers.clear();
    confirmed.clear();
  });

  const serverOnlyError = () =>
    new CommerceError("unsupported", "Cart mutations cannot run on the server.");

  /**
   * Run a mutation through the outbox, record errors, and refresh on `cart-gone`. Starts
   * synchronously when nothing is queued (so the optimistic overlay shows in the same frame).
   */
  function run<T>(errorKeys: ID[], start: (overlay: boolean) => Promise<T>): Promise<T> {
    if (isServer) return Promise.reject(serverOnlyError());
    const go = (): Promise<T> => {
      setError(errorKeys, undefined);
      return start(canOverlay()).catch((e: unknown) => {
        const err = toCommerceError(e);
        setError(errorKeys.length ? errorKeys : err.lineId ? [err.lineId] : [], err);
        if (isCommerceError(err, "cart-gone")) refresh(cart);
        throw err;
      });
    };
    return !waiters.length && !gated() ? go() : whenOpen().then(go);
  }

  // ---- actions ----------------------------------------------------------------
  const addAction = action(function* (
    inputs: LineInput[],
    ops: Extract<PendingLineOp, { kind: "add" }>[],
    overlay: boolean,
    settle: (ids: (ID | undefined)[]) => void,
  ) {
    affects(cart);
    if (overlay) {
      setLines(d => {
        for (const op of ops) applyPendingLineOp(d, op, caps);
      });
      addPending(
        ops.map(op => {
          const merged =
            caps.lineMerge === "merge"
              ? untrack(() => lines.find(l => sameLineKey(l, op.input)))
              : undefined;
          return merged?.id ?? op.tempId;
        }),
      );
    }
    const prevIds =
      caps.lineMerge === "separate"
        ? new Set(session.peek()?.lines.map(l => l.id) ?? [])
        : undefined;
    let res: CartMutationResult;
    try {
      res = yield session.add(inputs);
    } catch (e) {
      settle([]);
      throw e;
    }
    const used = new Set<ID>();
    settle(
      inputs.map(i => {
        const resultLines = res.cart?.lines ?? [];
        if (prevIds) {
          const fresh = resultLines.find(
            l => !prevIds.has(l.id) && !used.has(l.id) && sameLineKey(l, i),
          );
          if (fresh) {
            used.add(fresh.id);
            return fresh.id;
          }
        }
        return resultLines.findLast(l => sameLineKey(l, i))?.id;
      }),
    );
    setWarnings(res.warnings);
    refresh(cart);
    return res;
  });

  const lineAction = action(function* (
    id: ID,
    op: PendingLineOp,
    overlay: boolean,
    call: (realId: ID) => Promise<CartMutationResult>,
  ) {
    affects(cart);
    if (overlay) {
      setLines(d => {
        applyPendingLineOp(d, op, caps);
      });
      addPending([id]);
    }
    let realId: ID | undefined = id;
    if (isOptimisticId(id)) {
      realId = yield confirmed.get(id) ?? Promise.resolve(undefined);
      if (!realId)
        throw new CommerceError("not-found", "The line was not added to the cart.", { lineId: id });
    }
    const res: CartMutationResult = yield call(realId);
    setWarnings(res.warnings);
    refresh(cart);
    return res;
  });

  const cartAction = action(function* (call: () => Promise<CartMutationResult>) {
    affects(cart);
    const res: CartMutationResult = yield call();
    setWarnings(res.warnings);
    refresh(cart);
    return res;
  });

  const api: CartApi = {
    cart,
    lines,
    count,
    totals,
    discountCodes,
    giftCards,
    warnings,
    ready,
    isLinePending: id => pending().has(id),
    isCostPending: () => isPending(() => cart()?.totals),
    lineError: id => errors().get(id),

    add(input, preview) {
      const inputs = Array.isArray(input) ? input : [input];
      const ops = inputs.map(i => ({
        kind: "add" as const,
        tempId: makeOptimisticId(),
        input: i,
        ...(preview ? { preview } : {}),
      }));
      const keys = [...new Set(inputs.map(i => i.merchandiseId))];
      let settle!: (ids: (ID | undefined)[]) => void;
      const ids = new Promise<(ID | undefined)[]>(r => (settle = r));
      ops.forEach((op, i) => {
        const p = ids.then(list => list[i]);
        confirmed.set(op.tempId, p);
        void p.then(() => {
          const timer = setTimeout(() => {
            confirmedTimers.delete(timer);
            confirmed.delete(op.tempId);
          }, 30_000);
          confirmedTimers.add(timer);
        });
      });
      return run([...keys, ...ops.map(op => op.tempId)], overlay =>
        addAction(inputs, ops, overlay, settle),
      ).finally(() => settle([]));
    },

    updateQuantity(id, quantity) {
      const q = Math.max(0, Math.trunc(quantity));
      return run([id], overlay =>
        lineAction(id, { kind: "update", id, quantity: q }, overlay, realId =>
          session.update([{ id: realId, quantity: q }]),
        ),
      );
    },

    remove(id) {
      return run([id], overlay =>
        lineAction(id, { kind: "remove", id }, overlay, realId => session.remove([realId])),
      );
    },

    applyDiscount: code => run([], () => cartAction(() => session.applyDiscount(code))),
    removeDiscount: code => run([], () => cartAction(() => session.removeDiscount(code))),
    addGiftCard: code => run([], () => cartAction(() => session.addGiftCard(code))),
    removeGiftCard: id => run([], () => cartAction(() => session.removeGiftCard(id))),

    async checkout(opts) {
      if (isServer) throw serverOnlyError();
      await whenOpen();
      const handoff = await session.checkout();
      if (
        opts?.navigate !== false &&
        (handoff.kind === "redirect" || handoff.kind === "embedded") &&
        typeof location !== "undefined"
      )
        location.assign(handoff.url);
      return handoff;
    },

    refresh: () => void refresh(cart),
    affects: () => affects(cart),

    async holdActions(work) {
      holds++;
      try {
        return await work();
      } finally {
        holds--;
        queueMicrotask(pump);
      }
    },
  };
  return api;
}
