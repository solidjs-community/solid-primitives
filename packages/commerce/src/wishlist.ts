import {
  action,
  affects,
  createMemo,
  createSignal,
  refresh,
  untrack,
  type Accessor,
} from "solid-js";
import { isServer } from "@solidjs/web";
import { tryOnCleanup } from "@solid-primitives/utils";
import type { OpContext, WishlistBackend } from "./adapter.ts";
import { useCommerce, type Commerce } from "./context.ts";
import { createCustomer, onSessionChange } from "./customer.ts";
import { CommerceError } from "./errors.ts";
import { computationContext, plainContext } from "./internal/reactive.ts";
import type { ID, WishlistItem } from "./types.ts";

/** Minimal `Storage` shape (`localStorage`, `sessionStorage`, or a test fake). */
export interface WishlistStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LocalWishlistBackendOptions {
  /** Default `localStorage` (none on the server, where the list is always empty). */
  storage?: WishlistStorage;
  /** Storage key. Default `"commerce.wishlist"`. */
  key?: string;
}

/** A {@link WishlistBackend} kept in browser storage, plus `clear()`. */
export interface LocalWishlistBackend extends WishlistBackend {
  clear(): Promise<WishlistItem[]>;
}

const LOCAL = Symbol("commerce.localWishlist");
const DEFAULT_KEY = "commerce.wishlist";

const sameItem = (a: WishlistItem, productId: ID, variantId?: ID) =>
  a.productId === productId && (a.variantId ?? undefined) === (variantId ?? undefined);
const itemKey = (productId: ID, variantId?: ID) => JSON.stringify([productId, variantId ?? null]);

function defaultStorage(): WishlistStorage | undefined {
  if (isServer) return undefined;
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined; // access can throw (privacy mode, sandboxed iframes)
  }
}

function parseItems(raw: string | null): WishlistItem[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const out: WishlistItem[] = [];
    for (const v of data) {
      if (!v || typeof v !== "object" || typeof v.productId !== "string") continue;
      const item: WishlistItem = {
        productId: v.productId,
        addedAt: typeof v.addedAt === "number" ? v.addedAt : 0,
      };
      if (typeof v.variantId === "string") item.variantId = v.variantId;
      if (!out.some(i => sameItem(i, item.productId, item.variantId))) out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * A framework-free wishlist kept in `localStorage` (or any `Storage`-like object). The anonymous
 * source merged into the engine's list on login. On the server (no storage) it is always empty
 * and writes are no-ops.
 *
 * ```ts
 * const backend = makeLocalWishlistBackend({ key: "my-shop.wishlist" });
 * await backend.add({ productId: "p1", addedAt: Date.now() }, ctx);
 * ```
 */
export function makeLocalWishlistBackend(
  o: LocalWishlistBackendOptions = {},
): LocalWishlistBackend {
  const key = o.key ?? DEFAULT_KEY;
  const storage = () => o.storage ?? defaultStorage();
  const read = (): WishlistItem[] => {
    const s = storage();
    if (!s) return [];
    try {
      return parseItems(s.getItem(key));
    } catch {
      return [];
    }
  };
  const write = (list: WishlistItem[]): WishlistItem[] => {
    const s = storage();
    try {
      if (s) list.length ? s.setItem(key, JSON.stringify(list)) : s.removeItem(key);
    } catch {
      // quota / disabled storage: keep the in-memory answer
    }
    return list;
  };
  const backend: LocalWishlistBackend = {
    list: async () => read(),
    add: async item => {
      const list = read();
      if (list.some(i => sameItem(i, item.productId, item.variantId))) return list;
      const next: WishlistItem = { productId: item.productId, addedAt: item.addedAt };
      if (item.variantId !== undefined) next.variantId = item.variantId;
      return write([...list, next]);
    },
    remove: async (productId, variantId) =>
      write(read().filter(i => !sameItem(i, productId, variantId))),
    merge: async anonymous => {
      let list = read();
      for (const item of anonymous)
        if (!list.some(i => sameItem(i, item.productId, item.variantId))) list = [...list, item];
      return write(list);
    },
    clear: async () => write([]),
  };
  Object.defineProperty(backend, LOCAL, { value: true });
  return backend;
}

const isLocalBackend = (b: WishlistBackend): b is LocalWishlistBackend =>
  (b as unknown as Record<symbol, unknown>)[LOCAL] === true;

export interface CreateWishlistOptions {
  /**
   * - `"auto"` (default): the engine's wishlist when logged in and the adapter has one, else local.
   * - `"local"`: always {@link makeLocalWishlistBackend}.
   * - `"adapter"`: always the engine's (`adapter.wishlist`).
   * - a custom {@link WishlistBackend}.
   */
  backend?: WishlistBackend | "auto" | "local" | "adapter";
  /** Local storage key. Default `"commerce.wishlist"`. */
  key?: string;
  /** Storage for the local list. Default `localStorage`. */
  storage?: WishlistStorage;
  /** The commerce instance. Default: the nearest `<CommerceProvider>`'s. */
  commerce?: Commerce<any>;
}

export interface WishlistApi {
  /** Current items. Empty during SSR and hydration for the local list (it loads after hydration). */
  items: Accessor<WishlistItem[]>;
  /** Exact match on product and variant (`has(p)` means the product-level entry). */
  has(productId: ID, variantId?: ID): boolean;
  count: Accessor<number>;
  /** Adds or removes the exact entry. An action: call from handlers. */
  toggle(productId: ID, variantId?: ID): Promise<WishlistItem[]>;
  add(productId: ID, variantId?: ID): Promise<WishlistItem[]>;
  remove(productId: ID, variantId?: ID): Promise<WishlistItem[]>;
}

/**
 * Reactive wishlist. Not optimistic: items update when the backend answers.
 *
 * The local list uses `ssrSource: "client"` with an empty initial value, so the server and the
 * hydrating client both render an empty list and the stored list loads once hydration completes.
 * The engine list loads through an async memo (served by SSR). With the default `"auto"` backend,
 * a login merges the anonymous local list into the engine's once and clears the local one.
 *
 * ```ts
 * const wishlist = createWishlist();
 * <button onClick={() => wishlist.toggle(product.id)}>{wishlist.has(product.id) ? "♥" : "♡"}</button>
 * ```
 */
export function createWishlist(o: CreateWishlistOptions = {}): WishlistApi {
  const commerce = o.commerce ?? useCommerce();
  const choice = o.backend ?? "auto";
  const engine = commerce.capabilities.wishlist ? commerce.adapter.wishlist : undefined;

  const local: LocalWishlistBackend =
    typeof choice === "object" && isLocalBackend(choice)
      ? choice
      : makeLocalWishlistBackend({
          ...(o.key ? { key: o.key } : {}),
          ...(o.storage ? { storage: o.storage } : {}),
        });
  /** The non-local backend, if any. */
  const remoteBackend: WishlistBackend | undefined =
    typeof choice === "object" ? (isLocalBackend(choice) ? undefined : choice) : engine;

  // Only instantiate the customer session when "auto" mode can actually switch to a remote backend.
  const customer = choice === "auto" && remoteBackend ? createCustomer({ commerce }) : undefined;

  const useRemote = createMemo<boolean>(
    () => {
      if (!remoteBackend) return false;
      if (choice === "auto") return !!customer?.isLoggedIn();
      return choice !== "local";
    },
    { name: "commerce.wishlist.remote" },
  );

  const ctx = (): OpContext => plainContext(untrack(commerce.market), commerce.sessionStore);

  // ---- engine list: async memo, primed by mutations to avoid a re-read --------------
  let primed: WishlistItem[] | undefined;
  const remote = createMemo<WishlistItem[] | null>(
    () => {
      if (!useRemote()) return null;
      if (primed) {
        const p = primed;
        primed = undefined;
        return p;
      }
      return remoteBackend!.list(
        computationContext(untrack(commerce.market), commerce.sessionStore),
      );
    },
    { name: "commerce.wishlist.engine" },
  );

  // ---- local list: writable derived signal, client-only after hydration -------------
  let localGen = 0;
  let latestLocal: WishlistItem[] = [];
  const [localItems, setLocalItems] = createSignal<WishlistItem[]>(
    (): Promise<WishlistItem[]> => {
      const gen = localGen;
      return local.list(ctx()).then(
        list => (gen === localGen ? (latestLocal = list) : latestLocal),
        () => latestLocal,
      );
    },
    { ssrSource: "client", loadingValue: [], name: "commerce.wishlist.local" },
  );
  const setLocal = (list: WishlistItem[]) => {
    localGen++;
    latestLocal = list;
    setLocalItems(list);
  };

  const items = createMemo<WishlistItem[]>(() => (useRemote() ? (remote() ?? []) : localItems()), {
    name: "commerce.wishlist.items",
  });
  const keys = createMemo(() => new Set(items().map(i => itemKey(i.productId, i.variantId))));
  const count: Accessor<number> = () => items().length;

  const serverOnlyError = () =>
    new CommerceError("unsupported", "Wishlist mutations cannot run on the server.");

  // ---- mutations --------------------------------------------------------------------------
  const mutate = action(function* (run: (backend: WishlistBackend) => Promise<WishlistItem[]>) {
    const remoteMode = untrack(useRemote);
    if (remoteMode) affects(remote);
    const list: WishlistItem[] = yield run(remoteMode ? remoteBackend! : local);
    if (remoteMode) {
      primed = list;
      refresh(remote);
    } else setLocal(list);
    return list;
  });

  const add = (productId: ID, variantId?: ID) => {
    if (isServer) return Promise.reject(serverOnlyError());
    const item: WishlistItem = { productId, addedAt: Date.now() };
    if (variantId !== undefined) item.variantId = variantId;
    return mutate(b => b.add(item, ctx()));
  };
  const remove = (productId: ID, variantId?: ID) => {
    if (isServer) return Promise.reject(serverOnlyError());
    return mutate(b => b.remove(productId, variantId, ctx()));
  };

  // ---- login merge ------------------------------------------------------------------------
  if (choice === "auto" && remoteBackend) {
    const off = onSessionChange(commerce, async change => {
      if (change !== "login") return;
      const anonymous = await local.list(ctx());
      if (!anonymous.length) return;
      const target = remoteBackend;
      let merged: WishlistItem[] | undefined;
      if (target.merge) merged = await target.merge(anonymous, ctx());
      else for (const item of anonymous) merged = await target.add(item, ctx());
      await local.clear();
      setLocal([]);
      // Served to the engine memo when the login flips it to remote mode.
      if (merged) primed = merged;
    });
    tryOnCleanup(off);
  }

  return {
    items,
    has: (productId, variantId) => keys().has(itemKey(productId, variantId)),
    count,
    add,
    remove,
    toggle: (productId, variantId) =>
      untrack(keys).has(itemKey(productId, variantId))
        ? remove(productId, variantId)
        : add(productId, variantId),
  };
}

/** The provider's default wishlist (`backend: "auto"`), shared per commerce instance. */
export const useWishlist = (): WishlistApi => {
  const commerce = useCommerce();
  return commerce._lazy("wishlist", c => createWishlist({ commerce: c }));
};
