import type {
  CartRef,
  CartResult,
  CatalogPage,
  CatalogQuery,
  CheckoutHandoff,
  CommerceRaw,
  Customer,
  Dimension,
  ID,
  LineInput,
  LineUpdate,
  LoginRequest,
  LoginStep,
  Market,
  MarketOption,
  PredictiveResult,
  Product,
  ProductLookup,
  RegisterRequest,
  Selection,
  Variant,
  WishlistItem,
} from "./types.ts";

/**
 * What an engine can and cannot do. Primitives read these instead of assuming
 * every engine behaves the same; `makeCartSession` emulates the gaps it can.
 *
 * @experimental The adapter contract may change before 1.0.
 */
export interface Capabilities {
  cart: {
    /** `ref`: the cart is addressed by an id/key; `session`: by a rotating session token (Vendure). */
    identity: "ref" | "session";
    /** `false`: the engine creates the cart on the first add, so the core creates lazily. */
    createEmpty: boolean;
    /** `replace`: send the full code list (Shopify); `incremental`: add/remove one at a time. */
    discounts: { mode: "replace" | "incremental"; max: number };
    giftCards: boolean;
    /** Whether adding an existing merchandise id merges into the existing line. */
    lineMerge: "merge" | "separate" | "unknown";
    /** `rejects`: quantity 0 is an error, so the core maps it to remove. */
    zeroQuantity: "removes" | "rejects";
    /** `versioned`: the engine can raise `conflict`; the core refetches and retries once. */
    concurrency: "versioned" | "last-write-wins";
    /** `replace`: switching market needs a new cart; the core replays lines. */
    marketSwitch: "in-place" | "replace" | "none";
    marketSwitchDropsDiscounts: boolean;
    checkout: CheckoutHandoff["kind"];
    nestedLines: boolean;
    maxLines?: number;
    ttlDays?: number;
  };
  product: {
    /** `client`: resolve from the variant list; `matrix`: engine oracle; `server`: call `resolveVariant`. */
    variantResolution: "client" | "matrix" | "server";
    customizations: boolean;
    lookupBy: readonly ("slug" | "id")[];
  };
  catalog: {
    pagination: "cursor" | "offset";
    total: "exact" | "capped" | "search-only" | "none";
    /** Deepest reachable offset, e.g. commercetools 10 000. */
    maxOffset?: number;
    facets: "dynamic" | "declared" | "none";
    facetCounts: boolean;
    filtersWithoutCollection: "native" | "via-search" | "none";
    sorts: readonly {
      readonly id: string;
      readonly label: string;
      readonly contexts: readonly ("collection" | "search" | "all")[];
    }[];
    predictive: boolean;
  };
  markets: "list" | "fixed";
  customer:
    | false
    | {
        login: readonly ("credentials" | "redirect")[];
        register: boolean;
        cartAssociation: "explicit" | "merge-on-login";
        requiresServer: boolean;
      };
  wishlist: "native" | "customer-only" | false;
  /** `server-only`: credentials make browser use unsafe; run it behind `makeCommerceHandler`. */
  environment: "isomorphic" | "server-only";
}

export interface OpContext {
  market: Market;
  /** Abort signal for the in-flight request. Never forwarded over a transport. */
  signal?: AbortSignal;
  /** Server-side session (cookies) for credentials. Absent in the browser. */
  session?: SessionStore;
}

export interface CartOps<R extends CommerceRaw = CommerceRaw> {
  /** `ref === null` → `{ cart: null }`. A gone cart resolves `{ cart: null, ref: null }`. */
  get(ref: CartRef | null, ctx: OpContext): Promise<CartResult<R>>;
  create?(lines: LineInput[], ctx: OpContext): Promise<CartResult<R>>;
  /** `ref === null` is only passed when `createEmpty === false` (the engine creates on add). */
  addLines(ref: CartRef | null, lines: LineInput[], ctx: OpContext): Promise<CartResult<R>>;
  updateLines(ref: CartRef, lines: LineUpdate[], ctx: OpContext): Promise<CartResult<R>>;
  removeLines(ref: CartRef, ids: ID[], ctx: OpContext): Promise<CartResult<R>>;
  /** `discounts.mode === "replace"`. */
  setDiscountCodes?(ref: CartRef, codes: string[], ctx: OpContext): Promise<CartResult<R>>;
  /** `discounts.mode === "incremental"`. */
  addDiscountCode?(ref: CartRef, code: string, ctx: OpContext): Promise<CartResult<R>>;
  removeDiscountCode?(ref: CartRef, code: string, ctx: OpContext): Promise<CartResult<R>>;
  addGiftCard?(ref: CartRef, code: string, ctx: OpContext): Promise<CartResult<R>>;
  removeGiftCard?(ref: CartRef, id: ID, ctx: OpContext): Promise<CartResult<R>>;
  /** `marketSwitch === "in-place"`. May return a new ref. */
  setMarket?(ref: CartRef, market: Market, ctx: OpContext): Promise<CartResult<R>>;
  /** `cartAssociation === "explicit"`. */
  attachCustomer?(ref: CartRef, ctx: OpContext): Promise<CartResult<R>>;
  /** Call at click time only; redirect URLs may be single-use. */
  checkout(ref: CartRef, ctx: OpContext): Promise<CheckoutHandoff>;
}

export interface ProductOps<R extends CommerceRaw = CommerceRaw> {
  get(lookup: ProductLookup, ctx: OpContext): Promise<Product<R> | null>;
  resolveVariant?(productId: ID, selection: Selection, ctx: OpContext): Promise<Variant<R> | null>;
}

export interface CatalogOps<R extends CommerceRaw = CommerceRaw> {
  query(query: CatalogQuery, ctx: OpContext): Promise<CatalogPage<R>>;
  /** Filter tokens for engines with `facets: "none"`. */
  dimensions?(ctx: OpContext): Promise<Dimension[]>;
  predictive?(term: string, ctx: OpContext): Promise<PredictiveResult<R>>;
}

export interface MarketOps {
  list(ctx: Omit<OpContext, "market">): Promise<MarketOption[]>;
}

export interface CustomerOps<R extends CommerceRaw = CommerceRaw> {
  login(request: LoginRequest, ctx: OpContext): Promise<LoginStep>;
  /** Finish a redirect login (OAuth callback query). */
  completeLogin?(params: URLSearchParams, ctx: OpContext): Promise<LoginStep>;
  register?(request: RegisterRequest, ctx: OpContext): Promise<LoginStep>;
  logout(ctx: OpContext): Promise<void>;
  get(ctx: OpContext): Promise<Customer<R> | null>;
}

export interface WishlistBackend {
  list(ctx: OpContext): Promise<WishlistItem[]>;
  add(item: WishlistItem, ctx: OpContext): Promise<WishlistItem[]>;
  remove(productId: ID, variantId: ID | undefined, ctx: OpContext): Promise<WishlistItem[]>;
  /** Merge an anonymous list into the customer's list after login. */
  merge?(anonymous: WishlistItem[], ctx: OpContext): Promise<WishlistItem[]>;
}

/**
 * An engine adapter: plain async operations over normalized types.
 *
 * @experimental The adapter contract may change before 1.0.
 */
export interface CommerceAdapter<
  C extends Capabilities = Capabilities,
  R extends CommerceRaw = CommerceRaw,
> {
  readonly name: string;
  readonly capabilities: C;
  cart: CartOps<R>;
  product: ProductOps<R>;
  catalog: CatalogOps<R>;
  markets?: MarketOps;
  customer?: CustomerOps<R>;
  wishlist?: WishlistBackend;
}

/**
 * Key/value store for credentials on the server (usually httpOnly cookies):
 * customer tokens, PKCE verifiers, session tokens. Never read by UI code.
 */
export interface SessionStore {
  get(key: string): string | undefined;
  set(
    key: string,
    value: string | undefined,
    options?: { httpOnly?: boolean; maxAge?: number },
  ): void;
}

/** Every adapter operation, addressable over a transport. */
export const COMMERCE_OPS = [
  "cart.get",
  "cart.create",
  "cart.addLines",
  "cart.updateLines",
  "cart.removeLines",
  "cart.setDiscountCodes",
  "cart.addDiscountCode",
  "cart.removeDiscountCode",
  "cart.addGiftCard",
  "cart.removeGiftCard",
  "cart.setMarket",
  "cart.attachCustomer",
  "cart.checkout",
  "product.get",
  "product.resolveVariant",
  "catalog.query",
  "catalog.dimensions",
  "catalog.predictive",
  "markets.list",
  "customer.login",
  "customer.completeLogin",
  "customer.register",
  "customer.logout",
  "customer.get",
  "wishlist.list",
  "wishlist.add",
  "wishlist.remove",
  "wishlist.merge",
] as const;

export type CommerceOp = (typeof COMMERCE_OPS)[number];

/** Read-only ops safe to expose from a handler by default. */
export const READ_OPS: readonly CommerceOp[] = [
  "product.get",
  "product.resolveVariant",
  "catalog.query",
  "catalog.dimensions",
  "catalog.predictive",
  "markets.list",
];

/** Look up an adapter operation by its `domain.method` name. */
export function getOp(
  adapter: CommerceAdapter,
  op: CommerceOp,
): ((...args: any[]) => Promise<unknown>) | undefined {
  const [domain, method] = op.split(".") as [string, string];
  const group = (adapter as any)[domain];
  const fn = group?.[method];
  return typeof fn === "function" ? fn.bind(group) : undefined;
}

/**
 * Declare an adapter. Capabilities are kept as literal types and checked
 * against the implemented operations (throws on mismatch).
 *
 * ```ts
 * export const myAdapter = (o: Options) => defineAdapter("my-engine", caps, { cart: {...}, product: {...}, catalog: {...} });
 * ```
 */
export function defineAdapter<const C extends Capabilities, R extends CommerceRaw = CommerceRaw>(
  name: string,
  capabilities: C,
  impl: Omit<CommerceAdapter<C, R>, "name" | "capabilities">,
): CommerceAdapter<C, R> {
  const adapter = { name, capabilities, ...impl } as CommerceAdapter<C, R>;
  const problems = checkCapabilities(adapter as unknown as CommerceAdapter);
  if (problems.length)
    throw new Error(
      `[commerce] adapter "${name}" capability mismatch:\n- ${problems.join("\n- ")}`,
    );
  return adapter;
}

/** Returns capability/operation mismatches. Used by `defineAdapter` and the conformance suite. */
export function checkCapabilities(adapter: CommerceAdapter): string[] {
  const c = adapter.capabilities;
  const problems: string[] = [];
  const need = (cond: unknown, msg: string) => {
    if (!cond) problems.push(msg);
  };
  const { cart } = adapter;
  if (c.cart.discounts.max > 0) {
    if (c.cart.discounts.mode === "replace")
      need(cart.setDiscountCodes, 'discounts.mode "replace" requires cart.setDiscountCodes');
    else
      need(
        cart.addDiscountCode && cart.removeDiscountCode,
        'discounts.mode "incremental" requires cart.addDiscountCode and cart.removeDiscountCode',
      );
  }
  if (c.cart.createEmpty) need(cart.create, "cart.createEmpty requires cart.create");
  if (c.cart.giftCards)
    need(
      cart.addGiftCard && cart.removeGiftCard,
      "cart.giftCards requires addGiftCard/removeGiftCard",
    );
  if (c.cart.marketSwitch === "in-place")
    need(cart.setMarket, 'marketSwitch "in-place" requires cart.setMarket');
  if (c.cart.marketSwitch === "replace")
    need(cart.create, 'marketSwitch "replace" requires cart.create to replay lines');
  if (c.product.variantResolution === "server")
    need(
      adapter.product.resolveVariant,
      'variantResolution "server" requires product.resolveVariant',
    );
  if (c.catalog.predictive)
    need(adapter.catalog.predictive, "catalog.predictive requires catalog.predictive()");
  if (c.markets === "list") need(adapter.markets?.list, 'markets "list" requires markets.list');
  if (c.customer) {
    need(adapter.customer, "customer capability requires customer ops");
    if (c.customer.register)
      need(adapter.customer?.register, "customer.register requires customer.register()");
    if (c.customer.login.includes("redirect"))
      need(adapter.customer?.completeLogin, 'login "redirect" requires customer.completeLogin');
    if (c.customer.cartAssociation === "explicit")
      need(cart.attachCustomer, 'cartAssociation "explicit" requires cart.attachCustomer');
  } else need(!adapter.customer, "customer ops present but capabilities.customer is false");
  if (c.wishlist) need(adapter.wishlist, "wishlist capability requires a wishlist backend");
  else need(!adapter.wishlist, "wishlist ops present but capabilities.wishlist is false");
  return problems;
}
