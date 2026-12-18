import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
  type Accessor,
} from "solid-js";
import { isServer } from "@solidjs/web";
import {
  createLocationState,
  type LocationSetter,
  type LocationState,
} from "@solid-primitives/url";
import type { Capabilities, CommerceAdapter, OpContext, SessionStore } from "../adapter.ts";
import { marketScope } from "../cart/storage.ts";
import { useCommerce, type Commerce } from "../context.ts";
import type {
  Availability,
  Market,
  Money,
  Product,
  ProductLookup,
  Selection,
  Variant,
} from "../types.ts";
import {
  buildOptionMatrix,
  defaultSelection,
  isSelectionComplete,
  resolveVariant,
  selectionFromParams,
  selectionToParams,
  type OptionState,
} from "./variants.ts";

// ---------------------------------------------------------------------------
// Shared plumbing (also used by catalog/create.ts)
// ---------------------------------------------------------------------------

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

/**
 * @internal The browser location as a reactive store, or `undefined` where it cannot be read
 * (server render without a request event or `setLocationFallback`).
 */
export function tryLocationState():
  [LocationState, { push: LocationSetter; replace: LocationSetter }] | undefined {
  try {
    return createLocationState();
  } catch {
    return undefined;
  }
}

type SsrSource = "server" | "hybrid" | "client";

// ---------------------------------------------------------------------------
// createProduct
// ---------------------------------------------------------------------------

export interface CreateProductOptions extends CommerceSourceOptions {
  /** Hydration source of the product memo. Default `"server"` (rendered and serialized on the server). */
  ssrSource?: SsrSource;
  /** Hold the first streamed flush until the product resolves (recommended on PDPs for SEO). Default `false`. */
  deferStream?: boolean;
}

const lookupKey = (l: ProductLookup): string => ("slug" in l ? `slug:${l.slug}` : `id:${l.id}`);

/**
 * A product as an async memo keyed on the lookup and the market scope. `null` when there is
 * no lookup or the engine has no such product. Read it under `<Loading>`.
 *
 * ```ts
 * const product = createProduct(() => ({ slug: params.handle }), { deferStream: true });
 * <Loading><h1>{product()?.title}</h1></Loading>
 * ```
 */
export function createProduct(
  lookup: Accessor<ProductLookup | undefined>,
  o: CreateProductOptions = {},
): Accessor<Product | null> {
  const src = resolveCommerceSource(o);
  const adapter = src.adapter!;

  // Re-fetch only when the lookup's identity or the market scope changes.
  const key = createMemo(
    () => {
      const l = lookup();
      return l ? `${lookupKey(l)}|${marketScope(src.market())}` : undefined;
    },
    { name: "commerce.product.key" },
  );

  const options: Record<string, unknown> = { name: "commerce.product" };
  if (o.ssrSource) options.ssrSource = o.ssrSource;
  if (o.deferStream) options.deferStream = true;

  return createMemo<Product | null>(() => {
    if (key() === undefined) return null;
    const l = untrack(lookup)!;
    const ctx = computationContext(untrack(src.market), src.session);
    return adapter.product.get(l, ctx);
  }, options);
}

// ---------------------------------------------------------------------------
// createVariantSelection
// ---------------------------------------------------------------------------

export interface CreateVariantSelectionOptions extends CommerceSourceOptions {
  /** Controlled selection. `select` then only calls `onChange`; the URL is still synced. */
  selected?: Accessor<Selection>;
  /** Called with the next selection whenever `select` runs. */
  onChange?: (selection: Selection) => void;
  /**
   * Two-way sync with the URL (`?Color=Red&Size=M`), using `history.replaceState`. `allowed`
   * restricts the synced option names (exact case). Default `false`.
   */
  searchParams?: boolean | { allowed?: string[] };
  /** What to resolve for an incomplete selection. Default `"none"`. */
  fallback?: "none" | "first-available";
  /** Override `capabilities.product.variantResolution`. Default: the adapter's, else `"client"`. */
  resolution?: Capabilities["product"]["variantResolution"];
}

export interface VariantSelection {
  /** Current selection (option name → value label). */
  selected: Accessor<Selection>;
  /** Select `value` for option `name`. Call from event handlers. */
  select(name: string, value: string): void;
  /** Per-option picker state: selected/exists/available for each value. */
  options: Accessor<OptionState[]>;
  /** The resolved variant, or `undefined` until the selection resolves. Async in server resolution. */
  variant: Accessor<Variant | undefined>;
  price: Accessor<Money | undefined>;
  availability: Accessor<Availability | undefined>;
  /** `true` when a variant is resolved and for sale. */
  canAddToCart: Accessor<boolean>;
}

function sameSelection(a: Selection, b: Selection): boolean {
  if (a === b) return true;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}

/** Keep only option names in `names` whose value is a real value of that option. */
function validSelection(product: Product, sel: Selection, names?: string[]): Selection {
  const out: Selection = {};
  for (const option of product.options) {
    if (names && !names.includes(option.name)) continue;
    const v = sel[option.name];
    if (v !== undefined && option.values.some(x => x.label === v)) out[option.name] = v;
  }
  return out;
}

/** Product option names, restricted to `allowed` when given. */
const syncedNames = (product: Product, allowed: string[] | undefined): string[] =>
  product.options.map(o => o.name).filter(n => !allowed || allowed.includes(n));

/**
 * Variant picker state for a product.
 *
 * - The selection is a plain signal, written only by `select` (from handlers). It resets to the
 *   product's default selection (merged with URL params when `searchParams` is on) when the product
 *   id changes; a refetch of the same product (e.g. a market switch) keeps it.
 * - With `searchParams`, the selection is read from the URL on the server and the client (same
 *   first render) and written back with `history.replaceState` by a split effect.
 * - `variant` resolves on the client from the variant list or the engine matrix; with
 *   `variantResolution: "server"` a complete selection that the loaded variants cannot answer
 *   becomes an async call to `adapter.product.resolveVariant`.
 *
 * ```ts
 * const product = createProduct(() => ({ slug: params.handle }));
 * const picker = createVariantSelection(product, { searchParams: true });
 * <button onClick={() => picker.select("Size", "M")}>M</button>
 * <button disabled={!picker.canAddToCart()} onClick={() => cart.add({ merchandiseId: picker.variant()!.id, quantity: 1 })}>Add</button>
 * ```
 */
export function createVariantSelection(
  product: Accessor<Product | null | undefined>,
  o: CreateVariantSelectionOptions = {},
): VariantSelection {
  const src = resolveCommerceSource(o, true);
  const resolution =
    o.resolution ?? src.adapter?.capabilities.product.variantResolution ?? "client";
  const fallback = o.fallback ?? "none";
  const allowed = typeof o.searchParams === "object" ? o.searchParams.allowed : undefined;
  const loc = o.searchParams ? tryLocationState() : undefined;

  // Only a change of product identity resets the selection.
  const productId = createMemo(() => product()?.id ?? null, {
    name: "commerce.selection.productId",
  });

  const [internal, setInternal] = createSignal<Selection>(
    () => {
      const id = productId();
      const p = untrack(product);
      if (id === null || !p) return {};
      const base = defaultSelection(p);
      if (loc) {
        const names = syncedNames(p, allowed);
        Object.assign(
          base,
          validSelection(p, selectionFromParams(new URLSearchParams(loc[0].search), names), names),
        );
      }
      return base;
    },
    { equals: sameSelection, name: "commerce.selection" },
  );

  const selected: Accessor<Selection> = o.selected ?? internal;

  function select(name: string, value: string): void {
    if (o.selected) {
      o.onChange?.({ ...untrack(o.selected), [name]: value });
      return;
    }
    const next = setInternal(prev => ({ ...prev, [name]: value }));
    o.onChange?.(next);
  }

  // Selection → URL. Skips when the URL (plus defaults) already describes the selection, so the
  // first render never rewrites the URL and URL navigations do not echo back.
  if (loc && !isServer) {
    const [, { replace }] = loc;
    createEffect(
      () => {
        const p = product();
        return p ? { p, sel: selected() } : undefined;
      },
      v => {
        if (!v) return;
        const names = syncedNames(v.p, allowed);
        const current = new URLSearchParams(window.location.search);
        const fromUrl = {
          ...defaultSelection(v.p),
          ...validSelection(v.p, selectionFromParams(current, names), names),
        };
        if (sameSelection(validSelection(v.p, v.sel), fromUrl)) return;
        const next = selectionToParams(
          validSelection(v.p, v.sel, names),
          current,
          names,
        ).toString();
        if (next !== current.toString()) replace("search", next ? `?${next}` : "");
      },
      // Client-only: takes no hydration id, so later server-created nodes keep theirs.
      { transparent: true },
    );
  }

  const options = createMemo<OptionState[]>(
    () => {
      const p = product();
      return p ? buildOptionMatrix(p, selected()) : [];
    },
    { name: "commerce.selection.options" },
  );

  const adapter = src.adapter;
  const serverResolve = resolution === "server" && adapter?.product.resolveVariant;

  const variant = createMemo<Variant | undefined>(
    () => {
      const p = product();
      if (!p) return undefined;
      const sel = selected();
      if (!serverResolve) return resolveVariant(p, sel, { fallback });
      // Server resolution: the loaded variants answer first; the engine only when they cannot.
      const local = resolveVariant(p, sel);
      if (local) return local;
      if (!isSelectionComplete(p, sel))
        return fallback === "first-available" ? resolveVariant(p, sel, { fallback }) : undefined;
      // A value that is not one of the option's values cannot resolve anywhere.
      const valid = validSelection(p, sel);
      if (!isSelectionComplete(p, valid)) return undefined;
      const ctx = computationContext(untrack(src.market), src.session);
      return adapter.product.resolveVariant!(p.id, valid, ctx).then(v => v ?? undefined);
    },
    { name: "commerce.selection.variant" },
  );

  const price = createMemo(() => variant()?.price, { name: "commerce.selection.price" });
  const availability = createMemo(() => variant()?.availability, {
    name: "commerce.selection.availability",
  });
  const canAddToCart = createMemo(() => !!variant()?.availability.forSale, {
    name: "commerce.selection.canAddToCart",
  });

  return { selected, select, options, variant, price, availability, canAddToCart };
}
