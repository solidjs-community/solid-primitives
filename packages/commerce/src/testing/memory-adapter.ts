import {
  defineAdapter,
  type Capabilities,
  type CommerceAdapter,
  type CommerceOp,
  type OpContext,
  type SessionStore,
} from "../adapter.ts";
import { sameLineKey } from "../cart/project.ts";
import { decodeOffsetCursor, encodeOffsetCursor } from "../catalog/params.ts";
import { CommerceError } from "../errors.ts";
import { clampPageSize } from "../internal/http.ts";
import { currencyFallbackWarning, memorySession, sameCode } from "../internal/shared.ts";
import { priceDisplayFrom } from "../money.ts";
import type {
  Cart,
  CartLine,
  CartRef,
  CartResult,
  CartWarning,
  CatalogPage,
  CatalogQuery,
  CheckoutHandoff,
  Customer,
  CustomizationValue,
  Dimension,
  Facet,
  ID,
  LineInput,
  LineUpdate,
  LoginRequest,
  LoginStep,
  Market,
  MarketOption,
  Money,
  Product,
  ProductLookup,
  ProductSummary,
  RegisterRequest,
  Selection,
  Variant,
  WishlistItem,
} from "../types.ts";
import { sampleCollections, sampleMarkets, sampleProducts } from "./fixtures.ts";

export { sampleCollections, sampleMarkets, sampleProducts } from "./fixtures.ts";

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export interface MemoryCustomerSeed {
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
}

export interface MemoryAdapterOptions {
  /** Adapter name (also the `CartRef.adapter`). Default `"memory"`. */
  name?: string;
  /** Overrides merged into {@link defaultMemoryCapabilities}. */
  capabilities?: DeepPartial<Capabilities>;
  /** Catalog. Default {@link sampleProducts}. Prices are in USD and converted per market. */
  products?: Product[];
  /** Collection handle → product ids. Default {@link sampleCollections}. */
  collections?: Record<string, ID[]>;
  /** Default {@link sampleMarkets}. */
  markets?: MarketOption[];
  /** Milliseconds added to every op (after the engine has processed it). */
  latency?: number | ((op: CommerceOp) => number);
  /** Return an error to make `op` fail before it touches state. */
  faults?: (op: CommerceOp, args: unknown[]) => CommerceError | undefined;
  /** Code → percent off the merchandise subtotal, or `false` for a known-but-inapplicable code. Case-insensitive. */
  discountCodes?: Record<string, { percent: number } | false>;
  /** Gift card code → balance (USD decimal string). */
  giftCardBalances?: Record<string, string>;
  /** Max quantity per line (in addition to variant stock). */
  clampQuantity?: number;
  /** Clamp without reporting a `quantity-adjusted` warning (Medusa/BigCommerce-like). */
  silentClamp?: boolean;
  /** What exceeding stock does: clamp (default), clamp then throw `out-of-stock` with `partial` (Vendure), or throw. */
  stock?: "clamp" | "partial" | "error";
  /** Whether the engine reports warnings at all (discounts, clamps, currency). Default `true`. */
  reportsWarnings?: boolean;
  /** Seeded accounts. Default one `demo@example.com` / `password`. */
  customers?: MemoryCustomerSeed[];
}

/** Default capabilities: a Shopify-like engine. Override any part per test. */
export const defaultMemoryCapabilities: Capabilities = {
  cart: {
    identity: "ref",
    createEmpty: true,
    discounts: { mode: "replace", max: 5 },
    giftCards: true,
    lineMerge: "merge",
    zeroQuantity: "removes",
    concurrency: "last-write-wins",
    marketSwitch: "in-place",
    marketSwitchDropsDiscounts: false,
    checkout: "redirect",
    nestedLines: false,
  },
  product: { variantResolution: "client", customizations: false, lookupBy: ["slug", "id"] },
  catalog: {
    pagination: "cursor",
    total: "exact",
    facets: "dynamic",
    facetCounts: true,
    filtersWithoutCollection: "native",
    sorts: [
      { id: "relevance", label: "Relevance", contexts: ["all"] },
      { id: "price-asc", label: "Price: low to high", contexts: ["all"] },
      { id: "price-desc", label: "Price: high to low", contexts: ["all"] },
      { id: "title-asc", label: "Name", contexts: ["collection"] },
    ],
    predictive: true,
  },
  markets: "list",
  customer: {
    login: ["credentials"],
    register: true,
    cartAssociation: "explicit",
    requiresServer: false,
  },
  wishlist: "native",
  environment: "isomorphic",
};

// ---------------------------------------------------------------------------
// Engine money (the ENGINE may do arithmetic; the core may not)
// ---------------------------------------------------------------------------

/** USD → currency as a rational rate. */
const RATES: Record<string, [bigint, bigint]> = {
  USD: [1n, 1n],
  CAD: [135n, 100n],
  GBP: [79n, 100n],
  EUR: [92n, 100n],
};

function toMinor(amount: string): bigint {
  const neg = amount.startsWith("-");
  const [int = "0", frac = ""] = amount.replace(/^-/, "").split(".");
  const v = BigInt(int) * 100n + BigInt((frac + "00").slice(0, 2));
  return neg ? -v : v;
}

function fromMinor(minor: bigint, currencyCode: string): Money {
  const neg = minor < 0n;
  const abs = neg ? -minor : minor;
  const s = abs.toString().padStart(3, "0");
  return { amount: `${neg ? "-" : ""}${s.slice(0, -2)}.${s.slice(-2)}`, currencyCode };
}

function convertMinor(usdMinor: bigint, currency: string): bigint {
  const [num, den] = RATES[currency] ?? [1n, 1n];
  return (usdMinor * num + den / 2n) / den;
}

const currencyFor = (m: Market | undefined): string => {
  const c = m?.currencyCode?.toUpperCase();
  return c && RATES[c] ? c : "USD";
};

const convertMoney = (m: Money | undefined, currency: string): Money | undefined =>
  m && fromMinor(convertMinor(toMinor(m.amount), currency), currency);

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

interface MemoryLine {
  id: ID;
  merchandiseId: ID;
  quantity: number;
  attributes?: Record<string, string>;
  customizations?: Record<ID, CustomizationValue>;
  parentLineId?: ID;
}

export interface MemoryCart {
  id: string;
  publicId: string;
  secret: string;
  version: number;
  token?: string;
  market: Market;
  currencyCode: string;
  lines: MemoryLine[];
  codes: string[];
  giftCards: { id: ID; code: string; balanceMinor: bigint }[];
  customerId?: ID;
}

export interface MemoryAdapterState {
  carts: Map<string, MemoryCart>;
  /** Every op called, with its arguments (the trailing `ctx` omitted). */
  calls: { op: CommerceOp; args: unknown[] }[];
  products: Product[];
  customers: Map<ID, MemoryCustomerSeed & { id: ID }>;
  wishlists: Map<string, WishlistItem[]>;
  /** Number of calls to `op` (or all calls). */
  count(op?: CommerceOp): number;
  /** Simulate expiry/completion: the cart (or every cart) disappears. */
  expireCart(publicId?: string): void;
  /** Simulate a concurrent modification (bumps the version; `versioned` refs go stale). */
  touchCart(publicId?: string): void;
  /** The single cart, when exactly one exists. */
  onlyCart(): MemoryCart | undefined;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

function deepMerge<T>(base: T, over: unknown): T {
  if (!isPlainObject(over) || !isPlainObject(base)) return (over === undefined ? base : over) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) if (v !== undefined) out[k] = deepMerge(out[k], v);
  return out as T;
}

const clone = <T>(v: T): T => {
  if (v === undefined || v === null || typeof v !== "object") return v;
  if (v instanceof URLSearchParams) return new URLSearchParams(v) as T;
  if (Array.isArray(v)) return v.map(clone) as T;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) out[k] = typeof val === "function" ? val : clone(val);
  return out as T;
};

let instance = 0;
const DEFAULT_DISCOUNTS: Record<string, { percent: number } | false> = {
  SAVE10: { percent: 10 },
  SAVE20: { percent: 20 },
  EXPIRED: false,
};
const rand = (): string => {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i]!.toString(16).padStart(2, "0");
  return out;
};

/**
 * In-memory reference engine with configurable capabilities, latency and fault injection.
 * Honours every cart capability (discount modes, zero-quantity rejection, versioned conflicts,
 * lazy creation, session identity with a rotating ref, line merging, market switching) and
 * computes totals with BigInt minor units.
 *
 * ```ts
 * const adapter = makeMemoryAdapter({ capabilities: { cart: { discounts: { mode: "incremental", max: 1 } } } });
 * adapter.state.count("cart.updateLines");
 * ```
 */
export function makeMemoryAdapter(
  o: MemoryAdapterOptions = {},
): CommerceAdapter & { state: MemoryAdapterState } {
  const caps = deepMerge(defaultMemoryCapabilities, o.capabilities ?? {}) as Capabilities;
  const name = o.name ?? "memory";
  const inst = ++instance;
  const products = o.products ?? sampleProducts;
  const collections =
    o.collections ?? (o.products ? { all: products.map(p => p.id) } : sampleCollections);
  const markets = o.markets ?? sampleMarkets;
  const reports = o.reportsWarnings !== false;
  const discounts: Record<string, { percent: number } | false> = Object.fromEntries(
    Object.entries(o.discountCodes ?? DEFAULT_DISCOUNTS).map(([k, v]) => [k.toUpperCase(), v]),
  );
  const giftBalances: Record<string, string> = Object.fromEntries(
    Object.entries(o.giftCardBalances ?? { GIFT25: "25.00" }).map(([k, v]) => [k.toUpperCase(), v]),
  );
  let n = 0;
  const nextId = (prefix: string) => `${prefix}_${inst}_${++n}`;

  const state: MemoryAdapterState = {
    carts: new Map(),
    calls: [],
    products,
    customers: new Map(),
    wishlists: new Map(),
    count: op => (op ? state.calls.filter(c => c.op === op).length : state.calls.length),
    expireCart(publicId) {
      for (const [id, c] of state.carts)
        if (!publicId || c.publicId === publicId) state.carts.delete(id);
    },
    touchCart(publicId) {
      for (const c of state.carts.values()) if (!publicId || c.publicId === publicId) c.version++;
    },
    onlyCart: () => (state.carts.size === 1 ? [...state.carts.values()][0] : undefined),
  };
  for (const c of o.customers ?? [
    { email: "demo@example.com", password: "password", firstName: "Demo" },
  ]) {
    const id = nextId("cust");
    state.customers.set(id, { ...c, id });
  }

  const variantIndex = new Map<ID, { product: Product; variant: Variant }>();
  for (const product of products)
    for (const variant of product.variants) variantIndex.set(variant.id, { product, variant });

  // ---- op wrapper -----------------------------------------------------------
  const delay = (op: CommerceOp) => {
    const ms = typeof o.latency === "function" ? o.latency(op) : (o.latency ?? 0);
    return ms > 0 ? new Promise<void>(r => setTimeout(r, ms)) : Promise.resolve();
  };
  function wrap<A extends unknown[], T>(op: CommerceOp, fn: (...args: A) => T | Promise<T>) {
    return async (...args: A): Promise<T> => {
      state.calls.push({ op, args: args.slice(0, -1).map(clone) });
      let result: T | undefined;
      let error: unknown;
      const fault = o.faults?.(op, args);
      if (fault) error = fault;
      else
        try {
          result = clone(await fn(...args));
        } catch (e) {
          error = e;
        }
      await delay(op);
      if (error) throw error;
      return result as T;
    };
  }

  // ---- refs -------------------------------------------------------------------
  const tokens = new Map<string, string>(); // session token → cart id

  function issueRef(c: MemoryCart): CartRef {
    if (caps.cart.identity === "session") {
      if (c.token) tokens.delete(c.token);
      c.token = `tok_${rand()}${rand()}`;
      tokens.set(c.token, c.id);
      return { adapter: name, v: 1, data: `session:${c.token}` };
    }
    const v = caps.cart.concurrency === "versioned" ? `&v=${c.version}` : "";
    return { adapter: name, v: 1, data: `${c.id}?key=${c.secret}${v}` };
  }

  function resolveRef(ref: CartRef | null, mutation: boolean): MemoryCart | undefined {
    if (!ref) return undefined;
    if (ref.adapter !== name || ref.v !== 1)
      throw new CommerceError("invalid-input", "Foreign cart ref.");
    let cart: MemoryCart | undefined;
    if (ref.data.startsWith("session:")) {
      const id = tokens.get(ref.data.slice(8));
      cart = id ? state.carts.get(id) : undefined;
    } else {
      const m = /^([^?]+)\?key=([^&]+)(?:&v=(\d+))?$/.exec(ref.data);
      cart = m ? state.carts.get(m[1]!) : undefined;
      if (cart && cart.secret !== m![2]) cart = undefined;
      if (
        cart &&
        mutation &&
        caps.cart.concurrency === "versioned" &&
        Number(m![3]) !== cart.version
      )
        throw new CommerceError(
          "conflict",
          `Cart version ${m![3]} is stale (current ${cart.version}).`,
        );
    }
    return cart;
  }

  function mustResolve(ref: CartRef | null): MemoryCart {
    const cart = resolveRef(ref, true);
    if (!cart) throw new CommerceError("cart-gone", "The cart does not exist.");
    return cart;
  }

  // ---- cart building ----------------------------------------------------------
  const discountFor = (code: string) => discounts[code.toUpperCase()];

  function buildCart(c: MemoryCart): Cart {
    const cur = c.currencyCode;
    let subtotal = 0n;
    const lines: CartLine[] = c.lines.map(l => {
      const entry = variantIndex.get(l.merchandiseId)!;
      const unit = convertMinor(toMinor(entry.variant.price!.amount), cur);
      const lineSubtotal = unit * BigInt(l.quantity);
      subtotal += lineSubtotal;
      const line: CartLine = {
        id: l.id,
        merchandiseId: l.merchandiseId,
        productId: entry.product.id,
        title: entry.product.title,
        variantTitle: entry.variant.title,
        quantity: l.quantity,
        selection: { ...entry.variant.selection },
        cost: {
          unit: fromMinor(unit, cur),
          subtotal: fromMinor(lineSubtotal, cur),
          total: fromMinor(lineSubtotal, cur),
        },
      };
      if (entry.variant.image) line.image = entry.variant.image;
      if (entry.variant.compareAt)
        line.cost!.compareAtUnit = convertMoney(entry.variant.compareAt, cur);
      if (l.attributes) line.attributes = { ...l.attributes };
      if (l.customizations) line.customizations = { ...l.customizations };
      if (l.parentLineId) line.parentLineId = l.parentLineId;
      return line;
    });
    let percent = 0;
    for (const code of c.codes) {
      const d = discountFor(code);
      if (d) percent += d.percent;
    }
    const discount = (subtotal * BigInt(Math.min(100, percent))) / 100n;
    let remaining = subtotal - discount;
    const giftCards = c.giftCards.map(g => {
      const balance = convertMinor(g.balanceMinor, cur);
      const applied = balance < remaining ? balance : remaining;
      remaining -= applied;
      return {
        id: g.id,
        lastChars: g.code.slice(-4),
        applied: fromMinor(applied, cur),
        balance: fromMinor(balance, cur),
      };
    });
    const customer = c.customerId ? state.customers.get(c.customerId) : undefined;
    const cart: Cart = {
      publicId: c.publicId,
      lines,
      totalQuantity: c.lines.reduce((q, l) => q + l.quantity, 0),
      totals: {
        merchandiseSubtotal: fromMinor(subtotal, cur),
        discount: fromMinor(discount, cur),
        total: fromMinor(remaining, cur),
        estimated: true,
        taxIncluded: false,
      },
      currencyCode: cur,
      discountCodes: c.codes.map(code => {
        const d = discountFor(code);
        return d
          ? { code, applicable: true }
          : {
              code,
              applicable: false,
              reason: d === false ? "This code has expired." : "Unknown code.",
            };
      }),
      buyer: customer ? { email: customer.email, loggedIn: true } : { loggedIn: false },
    };
    if (caps.cart.giftCards) cart.giftCards = giftCards;
    return cart;
  }

  const result = (c: MemoryCart, warnings: CartWarning[] = []): CartResult => ({
    cart: buildCart(c),
    ref: issueRef(c),
    warnings: reports ? warnings : [],
  });

  function commit(c: MemoryCart, warnings: CartWarning[] = []): CartResult {
    c.version++;
    return result(c, warnings);
  }

  // ---- line engine --------------------------------------------------------------
  const maxFor = (v: Variant) =>
    Math.min(o.clampQuantity ?? Infinity, v.availability.quantity ?? Infinity);

  interface Applied {
    lines: MemoryLine[];
    warnings: CartWarning[];
    /** Out-of-stock / clamp failures that should surface as an error (`stock: partial|error`). */
    failure?: CommerceError;
  }

  function clampWarning(lineId: ID, requested: number, actual: number): CartWarning[] {
    return o.silentClamp
      ? []
      : [
          {
            code: "quantity-adjusted",
            message: `Only ${actual} available.`,
            lineId,
            requested,
            actual,
          },
        ];
  }

  function applyQuantityLimit(
    line: MemoryLine,
    requested: number,
    max: number,
    warnings: CartWarning[],
    currentFailure: CommerceError | undefined,
  ): CommerceError | undefined {
    if (requested <= max) {
      line.quantity = requested;
      return currentFailure;
    }
    if (o.stock === "error")
      throw new CommerceError("out-of-stock", `Only ${max} available.`, { lineId: line.id });
    line.quantity = max;
    if (o.stock === "partial")
      return (
        currentFailure ??
        new CommerceError("out-of-stock", `Only ${max} available.`, {
          lineId: line.id,
        })
      );
    warnings.push(...clampWarning(line.id, requested, max));
    return currentFailure;
  }

  function applyAdd(current: MemoryLine[], inputs: LineInput[]): Applied {
    const lines = current.map(l => ({ ...l }));
    const warnings: CartWarning[] = [];
    let failure: CommerceError | undefined;
    for (const input of inputs) {
      const entry = variantIndex.get(input.merchandiseId);
      if (!entry) {
        throw new CommerceError("invalid-input", `Unknown merchandise ${input.merchandiseId}.`, {
          field: "merchandiseId",
        });
      }
      if (!(input.quantity > 0))
        throw new CommerceError("invalid-input", "Quantity must be positive.", {
          field: "quantity",
        });
      if (!entry.variant.availability.forSale) {
        failure ??= new CommerceError("out-of-stock", `${entry.product.title} is not available.`);
        if (o.stock !== "partial") throw failure;
        continue;
      }
      let line =
        caps.cart.lineMerge === "merge" ? lines.find(l => sameLineKey(l, input)) : undefined;
      if (!line) {
        line = { id: nextId("line"), merchandiseId: input.merchandiseId, quantity: 0 };
        if (input.attributes) line.attributes = { ...input.attributes };
        if (input.customizations) line.customizations = { ...input.customizations };
        if (input.parentLineId) line.parentLineId = input.parentLineId;
        lines.push(line);
      }
      failure = applyQuantityLimit(
        line,
        line.quantity + input.quantity,
        maxFor(entry.variant),
        warnings,
        failure,
      );
    }
    return { lines: lines.filter(l => l.quantity > 0), warnings, failure };
  }

  function applyUpdate(current: MemoryLine[], updates: LineUpdate[]): Applied {
    let lines = current.map(l => ({ ...l }));
    const warnings: CartWarning[] = [];
    let failure: CommerceError | undefined;
    for (const u of updates) {
      const line = lines.find(l => l.id === u.id);
      if (!line)
        throw new CommerceError("invalid-input", `Unknown line ${u.id}.`, {
          lineId: u.id,
          field: "id",
        });
      if (u.quantity <= 0) {
        if (caps.cart.zeroQuantity === "rejects")
          throw new CommerceError("invalid-input", "Quantity must be at least 1.", {
            lineId: u.id,
            field: "quantity",
          });
        lines = lines.filter(l => l !== line);
        continue;
      }
      failure = applyQuantityLimit(
        line,
        u.quantity,
        maxFor(variantIndex.get(line.merchandiseId)!.variant),
        warnings,
        failure,
      );
      if (u.attributes) line.attributes = { ...u.attributes };
    }
    return { lines, warnings, failure };
  }

  /** Commit applied lines, throwing a `partial` error when the engine only did part of the work. */
  function commitLines(c: MemoryCart, applied: Applied): CartResult {
    c.lines = applied.lines;
    const res = commit(c, applied.warnings);
    if (applied.failure)
      throw new CommerceError(applied.failure.code, applied.failure.message, {
        lineId: applied.failure.lineId,
        partial: clone(res),
      });
    return res;
  }

  function newCart(lines: LineInput[], ctx: OpContext): CartResult {
    const applied = applyAdd([], lines);
    if (applied.failure && !applied.lines.length) throw applied.failure;
    const c: MemoryCart = {
      id: nextId("cart"),
      publicId: nextId("pub"),
      secret: `${rand()}${rand()}`,
      version: 0,
      market: { ...ctx.market },
      currencyCode: currencyFor(ctx.market),
      lines: [],
      codes: [],
      giftCards: [],
    };
    state.carts.set(c.id, c);
    return commitLines(c, applied);
  }

  // ---- customer session ------------------------------------------------------------
  const fallbackSession: SessionStore = memorySession();
  const SESSION_KEY = `${name}.customer`;
  const customerTokens = new Map<string, ID>();
  const sessionOf = (ctx?: { session?: SessionStore }) => ctx?.session ?? fallbackSession;
  const currentCustomer = (ctx?: { session?: SessionStore }) => {
    const tok = sessionOf(ctx).get(SESSION_KEY);
    const id = tok ? customerTokens.get(tok) : undefined;
    return id ? state.customers.get(id) : undefined;
  };
  const toCustomer = (c: MemoryCustomerSeed & { id: ID }): Customer => {
    const out: Customer = { id: c.id, email: c.email };
    if (c.firstName) out.firstName = c.firstName;
    if (c.lastName) out.lastName = c.lastName;
    return out;
  };
  function signIn(c: MemoryCustomerSeed & { id: ID }, ctx: OpContext): LoginStep {
    const tok = `ctok_${rand()}${rand()}`;
    customerTokens.set(tok, c.id);
    sessionOf(ctx).set(SESSION_KEY, tok, { httpOnly: true });
    return { kind: "done", customer: toCustomer(c) };
  }

  // ---- catalog ----------------------------------------------------------------------
  const priced = (v: Variant, cur: string): Variant => {
    const out: Variant = { ...v, availability: { ...v.availability } };
    if (v.price) out.price = convertMoney(v.price, cur)!;
    if (v.compareAt) out.compareAt = convertMoney(v.compareAt, cur)!;
    if (v.unitPrice) out.unitPrice = convertMoney(v.unitPrice, cur)!;
    return out;
  };
  const productFor = (p: Product, ctx: OpContext): Product => {
    const cur = currencyFor(ctx.market);
    const variants = p.variants.map(v => priced(v, cur));
    return { ...p, variants, price: priceDisplayFrom(variants) };
  };
  const summary = (p: Product): ProductSummary => {
    const s: ProductSummary = { id: p.id, title: p.title };
    if (p.slug) s.slug = p.slug;
    if (p.image) s.image = p.image;
    if (p.price) s.price = p.price;
    if (p.availableForSale !== undefined) s.availableForSale = p.availableForSale;
    return s;
  };
  const minPrice = (p: Product) =>
    p.variants.reduce<bigint | undefined>((m, v) => {
      const x = v.price ? toMinor(v.price.amount) : undefined;
      return x === undefined ? m : m === undefined || x < m ? x : m;
    }, undefined) ?? 0n;

  const parseToken = (t: string): { option: string; value: string } | "available" | undefined => {
    if (t === "available") return "available";
    const m = /^option:([^:]+):(.+)$/.exec(t);
    return m ? { option: m[1]!, value: m[2]! } : undefined;
  };

  function matchesFilters(p: Product, filters: string[]): boolean {
    const byOption = new Map<string, string[]>();
    let available = false;
    for (const t of filters) {
      const parsed = parseToken(t);
      if (!parsed)
        throw new CommerceError("invalid-input", `Unknown filter token ${t}.`, {
          field: "filters",
        });
      if (parsed === "available") available = true;
      else byOption.set(parsed.option, [...(byOption.get(parsed.option) ?? []), parsed.value]);
    }
    return p.variants.some(
      v =>
        (!available || v.availability.forSale) &&
        [...byOption].every(([opt, values]) => values.includes(v.selection[opt] ?? "")),
    );
  }

  /** Facets over `base`. `all` builds them even for a facet-less engine (its `dimensions()`). */
  function buildFacets(base: Product[], selected: string[], all = false): Facet[] {
    if (caps.catalog.facets === "none" && !all) return [];
    const facets: Facet[] = [];
    const names = [...new Set(base.flatMap(p => p.options.map(o => o.name)))];
    for (const optName of names) {
      const values = [
        ...new Set(
          base.flatMap(p =>
            p.options.filter(o => o.name === optName).flatMap(o => o.values.map(v => v.label)),
          ),
        ),
      ];
      facets.push({
        id: `option:${optName}`,
        label: optName,
        type: "list",
        multi: true,
        values: values.map(label => {
          const token = `option:${optName}:${label}`;
          const fv: Facet["values"][number] = { token, label, selected: selected.includes(token) };
          if (caps.catalog.facetCounts)
            fv.count = base.filter(p => matchesFilters(p, [token])).length;
          return fv;
        }),
      });
    }
    const availCount = base.filter(p => p.availableForSale).length;
    facets.push({
      id: "available",
      label: "In stock",
      type: "boolean",
      multi: false,
      values: [
        {
          token: "available",
          label: "In stock",
          selected: selected.includes("available"),
          ...(caps.catalog.facetCounts ? { count: availCount } : {}),
        },
      ],
    });
    return facets;
  }

  function decodeCursor(cursor: string | undefined): number {
    if (!cursor) return 0;
    if (caps.catalog.pagination === "offset") {
      const n = decodeOffsetCursor(cursor);
      if (n === undefined)
        throw new CommerceError("invalid-input", `Invalid cursor ${cursor}.`, { field: "cursor" });
      return n;
    }
    const m = /^mc_(\d+)$/.exec(cursor);
    if (!m)
      throw new CommerceError("invalid-input", `Invalid cursor ${cursor}.`, { field: "cursor" });
    return Number(m[1]);
  }
  const encodeCursor = (offset: number) =>
    caps.catalog.pagination === "offset" ? encodeOffsetCursor(offset) : `mc_${offset}`;

  function query(q: CatalogQuery, ctx: OpContext): CatalogPage {
    if (q.filters?.length && !q.collection && caps.catalog.filtersWithoutCollection === "none")
      throw new CommerceError("unsupported", "Filters require a collection on this engine.");
    let base = products;
    if (q.collection !== undefined) {
      const ids = collections[q.collection];
      base = ids ? products.filter(p => ids.includes(p.id)) : [];
    }
    if (q.term) {
      const t = q.term.toLowerCase();
      base = base.filter(
        p => p.title.toLowerCase().includes(t) || p.description?.value.toLowerCase().includes(t),
      );
    }
    const cur = currencyFor(ctx.market);
    if (q.price?.min !== undefined || q.price?.max !== undefined) {
      const min = q.price.min !== undefined ? toMinor(q.price.min) : undefined;
      const max = q.price.max !== undefined ? toMinor(q.price.max) : undefined;
      base = base.filter(p =>
        p.variants.some(v => {
          const x = v.price ? convertMinor(toMinor(v.price.amount), cur) : undefined;
          return (
            x !== undefined && (min === undefined || x >= min) && (max === undefined || x <= max)
          );
        }),
      );
    }
    const filters = q.filters ?? [];
    let items = filters.length ? base.filter(p => matchesFilters(p, filters)) : base.slice();
    if (q.sort !== undefined) {
      if (!caps.catalog.sorts.some(s => s.id === q.sort))
        throw new CommerceError("invalid-input", `Unsupported sort ${q.sort}.`, { field: "sort" });
      if (q.sort === "price-asc") items.sort((a, b) => Number(minPrice(a) - minPrice(b)));
      else if (q.sort === "price-desc") items.sort((a, b) => Number(minPrice(b) - minPrice(a)));
      else if (q.sort === "title-asc") items.sort((a, b) => a.title.localeCompare(b.title));
    }
    const first = clampPageSize(q.first, 12, 1000);
    const offset = decodeCursor(q.cursor);
    const cap = caps.catalog.maxOffset;
    const total = items.length;
    const page = items.slice(offset, offset + first);
    const pageInfo: CatalogPage["pageInfo"] = {};
    const nextOffset = offset + first;
    if (nextOffset < total) {
      if (cap !== undefined && nextOffset >= cap) pageInfo.end = "engine-cap";
      else pageInfo.next = encodeCursor(nextOffset);
    } else pageInfo.end = "exhausted";
    if (offset > 0) pageInfo.prev = encodeCursor(Math.max(0, offset - first));
    const t = caps.catalog.total;
    if (t === "exact" || t === "capped" || (t === "search-only" && q.term)) pageInfo.total = total;
    if (caps.catalog.pagination === "offset") pageInfo.page = Math.floor(offset / first) + 1;
    items = page;
    return {
      items: items.map(p => summary(productFor(p, ctx))),
      facets: buildFacets(base, filters),
      pageInfo,
    };
  }

  // ---- cart ops -----------------------------------------------------------------------
  const cart: CommerceAdapter["cart"] = {
    get: wrap("cart.get", (ref: CartRef | null, _ctx: OpContext) => {
      const c = resolveRef(ref, false);
      return c ? result(c) : { cart: null, ref: null, warnings: [] };
    }),
    addLines: wrap("cart.addLines", (ref: CartRef | null, lines: LineInput[], ctx: OpContext) => {
      if (!ref) return newCart(lines, ctx);
      const c = mustResolve(ref);
      return commitLines(c, applyAdd(c.lines, lines));
    }),
    updateLines: wrap("cart.updateLines", (ref: CartRef, lines: LineUpdate[], _ctx: OpContext) => {
      const c = mustResolve(ref);
      return commitLines(c, applyUpdate(c.lines, lines));
    }),
    removeLines: wrap("cart.removeLines", (ref: CartRef, ids: ID[], _ctx: OpContext) => {
      const c = mustResolve(ref);
      c.lines = c.lines.filter(
        l => !ids.includes(l.id) && !(l.parentLineId && ids.includes(l.parentLineId)),
      );
      return commit(c);
    }),
    checkout: wrap("cart.checkout", (ref: CartRef, _ctx: OpContext): CheckoutHandoff => {
      const c = mustResolve(ref);
      switch (caps.cart.checkout) {
        case "redirect":
          return {
            kind: "redirect",
            url: `https://checkout.memory.test/${c.publicId}?t=${rand()}`,
            singleUse: true,
          };
        case "embedded":
          return { kind: "embedded", url: `https://checkout.memory.test/embedded/${c.publicId}` };
        case "session":
          return {
            kind: "session",
            sessionId: `cs_${rand()}`,
            region: "memory",
            projectKey: "memory",
          };
        default:
          return { kind: "app", path: "/checkout" };
      }
    }),
  };

  // `createEmpty: false` + session identity (Vendure) has no create op: the first add creates the cart.
  if (caps.cart.createEmpty || caps.cart.marketSwitch === "replace" || caps.cart.identity === "ref")
    cart.create = wrap("cart.create", (lines: LineInput[], ctx: OpContext) => {
      if (!caps.cart.createEmpty && !lines.length)
        throw new CommerceError("invalid-input", "This engine cannot create an empty cart.");
      return newCart(lines, ctx);
    });

  const codeWarning = (code: string): CartWarning[] =>
    discountFor(code)
      ? []
      : [
          {
            code: "discount-not-applicable",
            message: `Discount code "${code}" is not applicable.`,
            discountCode: code,
          },
        ];

  if (caps.cart.discounts.mode === "replace") {
    cart.setDiscountCodes = wrap(
      "cart.setDiscountCodes",
      (ref: CartRef, codes: string[], _ctx: OpContext) => {
        const c = mustResolve(ref);
        const unique = codes.filter((x, i) => codes.findIndex(y => sameCode(y, x)) === i);
        if (unique.length > caps.cart.discounts.max)
          throw new CommerceError(
            "invalid-input",
            `At most ${caps.cart.discounts.max} discount codes.`,
            { field: "codes" },
          );
        c.codes = unique;
        return commit(c, unique.flatMap(codeWarning));
      },
    );
  } else {
    cart.addDiscountCode = wrap(
      "cart.addDiscountCode",
      (ref: CartRef, code: string, _ctx: OpContext) => {
        const c = mustResolve(ref);
        if (c.codes.some(x => sameCode(x, code))) return commit(c);
        // Incremental engines reject (silently, unless reporting) codes they cannot apply.
        if (!discountFor(code)) return commit(c, codeWarning(code));
        if (c.codes.length >= caps.cart.discounts.max)
          throw new CommerceError(
            "invalid-input",
            `At most ${caps.cart.discounts.max} discount codes.`,
            { field: "code" },
          );
        c.codes = [...c.codes, code];
        return commit(c);
      },
    );
    cart.removeDiscountCode = wrap(
      "cart.removeDiscountCode",
      (ref: CartRef, code: string, _ctx: OpContext) => {
        const c = mustResolve(ref);
        c.codes = c.codes.filter(x => !sameCode(x, code));
        return commit(c);
      },
    );
  }

  if (caps.cart.giftCards) {
    cart.addGiftCard = wrap("cart.addGiftCard", (ref: CartRef, code: string, _ctx: OpContext) => {
      const c = mustResolve(ref);
      const balance = giftBalances[code.toUpperCase()];
      if (balance === undefined)
        throw new CommerceError("invalid-input", "Unknown gift card.", { field: "code" });
      if (!c.giftCards.some(g => sameCode(g.code, code)))
        c.giftCards.push({ id: nextId("gc"), code, balanceMinor: toMinor(balance) });
      return commit(c);
    });
    cart.removeGiftCard = wrap("cart.removeGiftCard", (ref: CartRef, id: ID, _ctx: OpContext) => {
      const c = mustResolve(ref);
      c.giftCards = c.giftCards.filter(g => g.id !== id);
      return commit(c);
    });
  }

  if (caps.cart.marketSwitch === "in-place")
    cart.setMarket = wrap("cart.setMarket", (ref: CartRef, market: Market, _ctx: OpContext) => {
      const c = mustResolve(ref);
      const warnings: CartWarning[] = [];
      c.market = { ...market };
      c.currencyCode = currencyFor(market);
      const fallback = currencyFallbackWarning(market, c.currencyCode);
      if (fallback) warnings.push(fallback);
      if (caps.cart.marketSwitchDropsDiscounts) c.codes = [];
      // The engine issues a new credential on a market change.
      c.secret = `${rand()}${rand()}`;
      return commit(c, warnings);
    });

  if (caps.customer && caps.customer.cartAssociation === "explicit")
    cart.attachCustomer = wrap("cart.attachCustomer", (ref: CartRef, ctx: OpContext) => {
      const c = mustResolve(ref);
      const customer = currentCustomer(ctx);
      if (!customer) throw new CommerceError("unauthenticated", "Log in to attach the cart.");
      c.customerId = customer.id;
      return commit(c);
    });

  // ---- assemble ---------------------------------------------------------------------------
  const impl: Omit<CommerceAdapter, "name" | "capabilities"> = {
    cart,
    product: {
      get: wrap("product.get", (lookup: ProductLookup, ctx: OpContext) => {
        const by = "slug" in lookup ? "slug" : "id";
        if (!caps.product.lookupBy.includes(by))
          throw new CommerceError("unsupported", `Lookup by ${by} is not supported.`);
        const p = products.find(p =>
          "slug" in lookup ? p.slug === lookup.slug : p.id === lookup.id,
        );
        return p ? productFor(p, ctx) : null;
      }),
    },
    catalog: {
      query: wrap("catalog.query", query),
    },
  };

  if (caps.product.variantResolution === "server")
    impl.product.resolveVariant = wrap(
      "product.resolveVariant",
      (productId: ID, sel: Selection, ctx: OpContext) => {
        const p = products.find(p => p.id === productId);
        const v = p?.variants.find(
          v =>
            Object.entries(sel).every(([k, val]) => v.selection[k] === val) &&
            Object.keys(v.selection).length === Object.keys(sel).length,
        );
        return v ? priced(v, currencyFor(ctx.market)) : null;
      },
    );

  if (caps.catalog.facets === "none")
    impl.catalog.dimensions = wrap("catalog.dimensions", (_ctx: OpContext): Dimension[] =>
      buildFacets(products, [], true).map(f => ({
        id: f.id,
        label: f.label,
        values: f.values.map(v => ({ token: v.token, label: v.label })),
      })),
    );

  if (caps.catalog.predictive)
    impl.catalog.predictive = wrap("catalog.predictive", (term: string, ctx: OpContext) => {
      const t = term.trim().toLowerCase();
      if (!t) return { products: [], queries: [] };
      const hits = products.filter(p => p.title.toLowerCase().includes(t)).slice(0, 5);
      return {
        products: hits.map(p => summary(productFor(p, ctx))),
        queries: hits.slice(0, 3).map(p => p.title.toLowerCase()),
      };
    });

  if (caps.markets === "list")
    impl.markets = { list: wrap("markets.list", (_ctx: Omit<OpContext, "market">) => markets) };

  if (caps.customer) {
    const cc = caps.customer;
    impl.customer = {
      login: wrap("customer.login", (req: LoginRequest, ctx: OpContext): LoginStep => {
        if (req.kind === "redirect") {
          if (!cc.login.includes("redirect"))
            throw new CommerceError("unsupported", "Redirect login is not supported.");
          const st = rand();
          sessionOf(ctx).set(`${name}.oauth_state`, st, { httpOnly: true });
          return {
            kind: "redirect",
            url: `https://auth.memory.test/authorize?state=${st}&return_to=${encodeURIComponent(req.returnTo)}`,
          };
        }
        if (!cc.login.includes("credentials"))
          throw new CommerceError("unsupported", "Credential login is not supported.");
        const found = [...state.customers.values()].find(
          c => c.email.toLowerCase() === req.email.toLowerCase() && c.password === req.password,
        );
        if (!found) throw new CommerceError("unauthenticated", "Invalid email or password.");
        return signIn(found, ctx);
      }),
      logout: wrap("customer.logout", (ctx: OpContext) => {
        sessionOf(ctx).set(SESSION_KEY, undefined);
      }),
      get: wrap("customer.get", (ctx: OpContext) => {
        const c = currentCustomer(ctx);
        return c ? toCustomer(c) : null;
      }),
    };
    if (cc.login.includes("redirect"))
      impl.customer.completeLogin = wrap(
        "customer.completeLogin",
        (params: URLSearchParams, ctx: OpContext) => {
          const expected = sessionOf(ctx).get(`${name}.oauth_state`);
          if (!expected || params.get("state") !== expected)
            throw new CommerceError("unauthenticated", "Invalid OAuth state.");
          sessionOf(ctx).set(`${name}.oauth_state`, undefined);
          const first = [...state.customers.values()][0];
          if (!first) throw new CommerceError("unauthenticated", "No customer account available.");
          return signIn(first, ctx);
        },
      );
    if (cc.register)
      impl.customer.register = wrap("customer.register", (req: RegisterRequest, ctx: OpContext) => {
        if (
          [...state.customers.values()].some(c => c.email.toLowerCase() === req.email.toLowerCase())
        )
          throw new CommerceError("invalid-input", "An account with this email already exists.", {
            field: "email",
          });
        const id = nextId("cust");
        const c = { ...req, id };
        state.customers.set(id, c);
        return signIn(c, ctx);
      });
  }

  if (caps.wishlist) {
    const keyFor = (ctx: OpContext) => {
      const c = currentCustomer(ctx);
      if (!c && caps.wishlist === "customer-only")
        throw new CommerceError("unauthenticated", "Log in to use the wishlist.");
      return c ? c.id : "anonymous";
    };
    const listOf = (ctx: OpContext) => state.wishlists.get(keyFor(ctx)) ?? [];
    const same = (a: WishlistItem, productId: ID, variantId?: ID) =>
      a.productId === productId && (a.variantId ?? undefined) === (variantId ?? undefined);
    impl.wishlist = {
      list: wrap("wishlist.list", (ctx: OpContext) => listOf(ctx)),
      add: wrap("wishlist.add", (item: WishlistItem, ctx: OpContext) => {
        const list = listOf(ctx);
        const next = list.some(i => same(i, item.productId, item.variantId))
          ? list
          : [...list, item];
        state.wishlists.set(keyFor(ctx), next);
        return next;
      }),
      remove: wrap(
        "wishlist.remove",
        (productId: ID, variantId: ID | undefined, ctx: OpContext) => {
          const next = listOf(ctx).filter(i => !same(i, productId, variantId));
          state.wishlists.set(keyFor(ctx), next);
          return next;
        },
      ),
      merge: wrap("wishlist.merge", (anonymous: WishlistItem[], ctx: OpContext) => {
        let next = listOf(ctx);
        for (const item of anonymous)
          if (!next.some(i => same(i, item.productId, item.variantId))) next = [...next, item];
        state.wishlists.set(keyFor(ctx), next);
        return next;
      }),
    };
  }

  const adapter = defineAdapter(name, caps, impl) as CommerceAdapter;
  return Object.assign(adapter, { state });
}
