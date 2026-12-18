# @solid-primitives/commerce: recommended design

This design builds on **B (solid2-native)** for the reactive layer. From **A (adapter-first)** it takes the `CartRef` contract, `defineAdapter` with capabilities inferred from types, core emulation, and the conformance suite. From **C (minimal-headless)** it takes the rule that types are optional rather than faked, plus a listing fed by a fetcher. Every fix listed in the critique is applied below.

## 1. Architecture overview

| Layer                                      | Contents                                                                                                                                                                                                                                                                          | Solid?                           |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| **L0 Contract** (`types.ts`, `adapter.ts`) | A small normalized domain, the `CommerceAdapter` interface (plain async ops grouped by domain), static typed `Capabilities`, the opaque `CartRef`, and `CommerceError`.                                                                                                           | No                               |
| **L1 Kernel (make\*)**                     | Money conversion and formatting, the variant resolver and option matrix, catalog URL codec, `makeCartSession` (queue, coalescing, emulation, reconcile, recovery), `CartRefStorage`, and the transport split (`makeCommerceHandler` / `makeRemoteAdapter`).                       | No lifecycle, SSR- and Node-safe |
| **L2 Reactive (create\*)**                 | Async memos for reads, `action()` generators for writes, a single `createOptimisticStore` for lines, one `createOptimistic<Set<ID>>` for line-pending state, and `affects()` on cost and discounts. `createCommerce`, `CommerceProvider` and `useCommerce` are built per request. | Yes                              |
| **L3 Adapters** (subpaths)                 | Hand-written GraphQL or REST over an injectable `fetch`, with no vendor SDKs and no `@solid-primitives/graphql` dependency (the package ships an internal ~40-line `gql.ts`). Secret-holding engines get `/server` subpaths.                                                      | No                               |

Rules that apply to every layer:

- No money arithmetic ever feeds totals. Totals come only from the server, and while a mutation is in flight they show as pending via `isPending`.
- Engine credentials (the Shopify `?key=`, the commercetools version and anonymousId, the Vendure session token, customer tokens) live **only** inside `CartRef`/`SessionStore`. They never appear on `Cart` and never enter hydration data.
- A field the engine cannot supply is optional or `undefined`. It is never filled with a placeholder.

## 2. Normalized types

```ts
// ---- ids / money ----
type ID = string & {}; // opaque everywhere
interface Money {
  amount: string /* exact decimal, major units */;
  currencyCode: string; /* uppercased, may be non-ISO */
}
type MoneyInput =
  | { decimal: string | number; currencyCode: string } // Shopify string; Medusa/BC number -> shortest round-trip string, NOT ISO rounding
  | { minor: number | bigint; fractionDigits: number; currencyCode: string }; // CT centAmount/preciseAmount, Saleor fractionalAmount, Vendure int+config precision
type PriceDisplay =
  | { kind: "single"; price: Money; compareAt?: Money }
  | { kind: "range"; min: Money; max: Money; compareAtMin?: Money; compareAtMax?: Money };

// ---- market ----
interface Market {
  country?: string;
  language?: string;
  currencyCode?: string;
  channel?: string; /* Saleor channel | Vendure token | Medusa region | BC channelId | CT store */
}
interface MarketOption {
  id: ID;
  label: string;
  market: Market;
  currency: { code: string; symbol?: string };
  languages?: string[];
}
declare function marketScope(m: Market): string; // cache key + cart-ref cookie scope

// ---- extensibility ----
interface CommerceRaw {
  product?: unknown;
  variant?: unknown;
  listItem?: unknown;
  cart?: unknown;
  line?: unknown;
  customer?: unknown;
}
type WithRaw<R extends CommerceRaw, K extends keyof CommerceRaw> = { raw?: R[K] }; // opt-in includeRaw; stripped from SSR payload unless opted in
interface CommerceExtensions {
  product: {};
  variant: {};
  cart: {};
  line: {};
} // declaration merging for fragment extensions -> `ext`

// ---- product ----
interface Image {
  url: string;
  alt?: string;
  width?: number;
  height?: number;
}
interface Availability {
  forSale: boolean;
  backorder?: boolean;
  quantity?: number | null /* null = hidden */;
  level?: "in" | "low" | "out";
}
interface OptionValue {
  id: ID;
  label: string;
  swatch?: { color?: string; image?: Image };
  linkedProductHandle?: string;
}
interface ProductOption {
  id: ID;
  name: string;
  values: OptionValue[];
}
type Selection = Record<string, string>; // option NAME -> value label, exact case
interface Customization {
  // BigCommerce modifiers, typed (not string attrs)
  id: ID;
  name: string;
  required: boolean;
  kind: "choice" | "checkbox" | "text" | "number" | "date" | "file";
  values?: OptionValue[];
}
type CustomizationValue =
  string | number | boolean | { date: string } | { fileId: string } | { valueIds: ID[] };
interface Variant<R extends CommerceRaw = CommerceRaw> extends WithRaw<R, "variant"> {
  id: ID;
  sku?: string;
  title: string;
  selection: Selection;
  price?: Money;
  compareAt?: Money;
  unitPrice?: Money; // OPTIONAL: CT w/o priceCurrency, Medusa null calculated_amount
  availability: Availability;
  image?: Image;
  quantityRule?: { min?: number; max?: number; increment?: number };
  ext?: CommerceExtensions["variant"];
}
interface ProductSummary<R extends CommerceRaw = CommerceRaw> extends WithRaw<R, "listItem"> {
  id: ID;
  slug?: string /* handle | BC path | CT localized slug projected */;
  title: string;
  image?: Image;
  price?: PriceDisplay;
  availableForSale?: boolean;
}
interface Product<R extends CommerceRaw = CommerceRaw> extends ProductSummary<R> {
  description?: { format: "html" | "text" | "editorjs" | "markdown"; value: string };
  images: Image[];
  options: ProductOption[];
  customizations?: Customization[];
  variants: Variant<R>[];
  variantsComplete: boolean;
  matrix?: { exists(s: Selection): boolean; available(s: Selection): boolean }; // Shopify encoded oracle
  ext?: CommerceExtensions["product"];
}
type ProductLookup = { slug: string } | { id: ID };

// ---- catalog ----
type Cursor = string & {}; // opaque; offset engines encode "o:48"
interface PageInfo {
  next?: Cursor;
  prev?: Cursor;
  total?: number;
  totalCapped?: boolean;
  page?: number;
  end?: "exhausted" | "engine-cap";
}
interface FacetValue {
  token: string /* opaque, re-submittable */;
  label: string;
  count?: number;
  selected: boolean;
  swatch?: OptionValue["swatch"];
}
interface Facet {
  id: ID;
  label: string;
  type: "list" | "range" | "boolean";
  multi: boolean;
  values: FacetValue[];
  range?: { min: string; max: string };
}
interface Dimension {
  id: ID;
  label: string;
  values: { token: string; label: string }[];
} // adapter-emitted filter tokens when facets === "none"
interface CatalogQuery {
  collection?: string;
  term?: string;
  filters?: string[] /* tokens */;
  price?: { min?: string; max?: string };
  sort?: string;
  first?: number;
  cursor?: Cursor;
}
interface CatalogPage<R extends CommerceRaw = CommerceRaw> {
  items: ProductSummary<R>[];
  facets: Facet[];
  pageInfo: PageInfo;
}

// ---- cart ----
interface CartLine<R extends CommerceRaw = CommerceRaw> extends WithRaw<R, "line"> {
  id: ID; // "optimistic:<n>" until confirmed
  merchandiseId: ID;
  productId?: ID;
  title: string;
  variantTitle?: string;
  image?: Image;
  quantity: number;
  selection?: Selection;
  attributes?: Record<string, string>; // Shopify attributes / line properties
  customizations?: Record<ID, CustomizationValue>; // BC modifiers, typed
  cost?: { unit?: Money; compareAtUnit?: Money; subtotal?: Money; total?: Money }; // server only
  quantityRule?: Variant["quantityRule"];
  editable?: { quantity: boolean; remove: boolean };
  parentLineId?: ID;
  components?: CartLine<R>[];
  ext?: CommerceExtensions["line"];
}
interface CartTotals {
  merchandiseSubtotal?: Money; // lines only (Shopify subtotalAmount, Medusa item_subtotal)
  discount?: Money; // ONLY if engine returns it (absent on Shopify)
  shipping?: Money;
  tax?: Money;
  duty?: Money;
  total?: Money;
  estimated: boolean;
  taxIncluded?: boolean;
}
interface DiscountCode {
  code: string;
  applicable: boolean;
  reason?: string;
}
interface GiftCard {
  id: ID;
  lastChars?: string;
  applied?: Money;
  balance?: Money;
} // separate from codes (Saleor shared arg)
interface Cart<R extends CommerceRaw = CommerceRaw> extends WithRaw<R, "cart"> {
  publicId: ID; // safe to render; NOT the credential
  lines: CartLine<R>[];
  totalQuantity: number;
  totals: CartTotals;
  currencyCode: string;
  discountCodes: DiscountCode[];
  giftCards?: GiftCard[];
  buyer?: { email?: string; country?: string; loggedIn: boolean };
  note?: string;
  ext?: CommerceExtensions["cart"];
  // NO revision/version/ref here
}
interface CartRef {
  adapter: string;
  v: 1;
  data: string;
} // opaque, SECRET, never in memo values
interface CartWarning {
  code:
    | "quantity-adjusted"
    | "out-of-stock"
    | "unavailable-in-market"
    | "discount-not-applicable"
    | "discount-replaced"
    | "discounts-dropped"
    | "currency-fallback"
    | "line-not-replayed"
    | (string & {});
  message: string;
  lineId?: ID;
  discountCode?: string;
  requested?: number;
  actual?: number;
}
interface CartResult<R extends CommerceRaw = CommerceRaw> {
  cart: Cart<R> | null;
  ref: CartRef | null;
  warnings: CartWarning[];
}
interface LineInput {
  merchandiseId: ID;
  quantity: number;
  attributes?: Record<string, string>;
  customizations?: Record<ID, CustomizationValue>;
  sellingPlanId?: ID;
  parentLineId?: ID;
}

// ---- checkout ----
type CheckoutHandoff =
  | { kind: "redirect"; url: string; singleUse?: boolean } // Shopify, BC
  | { kind: "embedded"; url: string } // BC embeddedCheckoutUrl
  | { kind: "session"; sessionId: string; region: string; projectKey: string } // CT (user loads CT Checkout SDK)
  | { kind: "app"; path?: string }; // Medusa/Saleor/Vendure: app-owned route

// ---- customer / wishlist ----
type LoginRequest =
  { kind: "credentials"; email: string; password: string } | { kind: "redirect"; returnTo: string }; // Shopify Customer Account (PKCE verifier/state in server session)
type RegisterRequest = { email: string; password: string; firstName?: string; lastName?: string };
type LoginStep =
  | { kind: "done"; customer: Customer }
  | { kind: "redirect"; url: string }
  | { kind: "verification-required"; message?: string }; // tokens NEVER returned to client
interface Customer<R extends CommerceRaw = CommerceRaw> extends WithRaw<R, "customer"> {
  id: ID;
  email?: string;
  firstName?: string;
  lastName?: string;
}
interface WishlistItem {
  productId: ID;
  variantId?: ID;
  addedAt: number;
}

class CommerceError extends Error {
  code:
    | "not-found"
    | "cart-gone"
    | "conflict"
    | "unauthenticated"
    | "invalid-input"
    | "out-of-stock"
    | "throttled"
    | "unsupported"
    | "transport"
    | "engine"
    | (string & {});
  field?: string;
  lineId?: ID;
  engineCode?: string;
  retryable: boolean;
  partial?: CartResult; // Vendure InsufficientStockError -> adopt, don't revert
}
```

## 3. Adapter interface and capabilities

```ts
interface Capabilities {
  cart: {
    identity: "ref" | "session"; // Vendure = session (lazy, header-rotated)
    createEmpty: boolean; // false: Vendure, BC -> core creates lazily on first add
    discounts: { mode: "replace" | "incremental"; max: number }; // Shopify replace/250; Saleor incr/1; BC incr/1 (verify)
    giftCards: boolean;
    lineMerge: "merge" | "separate" | "unknown";
    zeroQuantity: "removes" | "rejects";
    concurrency: "versioned" | "last-write-wins";
    marketSwitch: "in-place" | "replace" | "none";
    marketSwitchDropsDiscounts: boolean; // BC
    checkout: CheckoutHandoff["kind"];
    nestedLines: boolean;
    maxLines?: number;
    ttlDays?: number;
  };
  product: {
    variantResolution: "client" | "matrix" | "server";
    customizations: boolean;
    lookupBy: ("slug" | "id")[];
  };
  catalog: {
    pagination: "cursor" | "offset";
    total: "exact" | "capped" | "search-only" | "none";
    maxOffset?: number; // CT 10_000
    facets: "dynamic" | "declared" | "none";
    facetCounts: boolean;
    filtersWithoutCollection: "native" | "via-search" | "none";
    sorts: { id: string; label: string; contexts: ("collection" | "search" | "all")[] }[];
    predictive: boolean;
  };
  markets: "list" | "fixed";
  customer:
    | false
    | {
        login: ("credentials" | "redirect")[];
        register: boolean;
        cartAssociation: "explicit" | "merge-on-login";
        requiresServer: boolean;
      };
  wishlist: "native" | "customer-only" | false;
  environment: "isomorphic" | "server-only"; // CT, BC customer ops -> server-only
}

interface OpContext {
  market: Market;
  signal?: AbortSignal; /* never forwarded over transport */
}

interface CommerceAdapter<
  C extends Capabilities = Capabilities,
  R extends CommerceRaw = CommerceRaw,
> {
  readonly name: string;
  readonly capabilities: C;
  cart: {
    get(ref: CartRef | null, ctx: OpContext): Promise<CartResult<R>>; // null cart => gone/completed
    create?(lines: LineInput[], ctx: OpContext): Promise<CartResult<R>>; // required iff createEmpty || identity==="ref"
    addLines(ref: CartRef | null, lines: LineInput[], ctx: OpContext): Promise<CartResult<R>>;
    updateLines(
      ref: CartRef,
      lines: { id: ID; quantity: number; attributes?: Record<string, string> }[],
      ctx: OpContext,
    ): Promise<CartResult<R>>;
    removeLines(ref: CartRef, ids: ID[], ctx: OpContext): Promise<CartResult<R>>;
    setDiscountCodes?(ref: CartRef, codes: string[], ctx: OpContext): Promise<CartResult<R>>; // mode "replace"
    addDiscountCode?(ref: CartRef, code: string, ctx: OpContext): Promise<CartResult<R>>; // mode "incremental"
    removeDiscountCode?(ref: CartRef, code: string, ctx: OpContext): Promise<CartResult<R>>; // CT resolves code->ref id internally
    addGiftCard?(ref: CartRef, code: string, ctx: OpContext): Promise<CartResult<R>>;
    removeGiftCard?(ref: CartRef, id: ID, ctx: OpContext): Promise<CartResult<R>>;
    setMarket?(ref: CartRef, market: Market, ctx: OpContext): Promise<CartResult<R>>; // may return NEW ref
    attachCustomer?(ref: CartRef, ctx: OpContext): Promise<CartResult<R>>; // absent when merge-on-login
    checkout(ref: CartRef, ctx: OpContext): Promise<CheckoutHandoff>; // click time only
  };
  product: {
    get(lookup: ProductLookup, ctx: OpContext): Promise<Product<R> | null>;
    resolveVariant?(productId: ID, sel: Selection, ctx: OpContext): Promise<Variant<R> | null>;
  };
  catalog: {
    query(q: CatalogQuery, ctx: OpContext): Promise<CatalogPage<R>>;
    dimensions?(ctx: OpContext): Promise<Dimension[]>; // tokens for facets:"none" engines
    predictive?(
      term: string,
      ctx: OpContext,
    ): Promise<{ products: ProductSummary<R>[]; queries: string[] }>;
  };
  markets?: { list(ctx: Omit<OpContext, "market">): Promise<MarketOption[]> };
  customer?: {
    login(req: LoginRequest, ctx: OpContext): Promise<LoginStep>;
    completeLogin?(params: URLSearchParams, ctx: OpContext): Promise<LoginStep>;
    register?(req: RegisterRequest, ctx: OpContext): Promise<LoginStep>;
    logout(ctx: OpContext): Promise<void>;
    get(ctx: OpContext): Promise<Customer<R> | null>;
  };
  wishlist?: WishlistBackend;
}
interface WishlistBackend {
  list(ctx: OpContext): Promise<WishlistItem[]>;
  add(i: WishlistItem, ctx: OpContext): Promise<WishlistItem[]>;
  remove(productId: ID, variantId: ID | undefined, ctx: OpContext): Promise<WishlistItem[]>;
  merge?(anon: WishlistItem[], ctx: OpContext): Promise<WishlistItem[]>;
}

/** Customer tokens, PKCE verifier/state, CT version/anonymousId, Vendure token live here, never in memos. */
interface SessionStore {
  get(key: string): string | undefined;
  set(key: string, v: string | undefined, o?: { httpOnly?: boolean; maxAge?: number }): void;
}

declare function defineAdapter<
  const C extends Capabilities,
  A extends Omit<CommerceAdapter<C>, "capabilities">,
>(caps: C, impl: A): A & { capabilities: C };
// dev assertions: discounts.mode matches implemented op; createEmpty implies create; customer.register implies register op; etc.

// transport (analytics relay precedent)
type CommerceOp =
  | "cart.get"
  | "cart.create"
  | "cart.addLines"
  | "cart.updateLines"
  | "cart.removeLines"
  | "cart.setDiscountCodes"
  | "cart.addDiscountCode"
  | "cart.removeDiscountCode"
  | "cart.addGiftCard"
  | "cart.removeGiftCard"
  | "cart.setMarket"
  | "cart.attachCustomer"
  | "cart.checkout"
  | "product.get"
  | "product.resolveVariant"
  | "catalog.query"
  | "catalog.dimensions"
  | "catalog.predictive"
  | "markets.list"
  | "customer.login"
  | "customer.completeLogin"
  | "customer.register"
  | "customer.logout"
  | "customer.get"
  | "wishlist.list"
  | "wishlist.add"
  | "wishlist.remove"
  | "wishlist.merge";
type CommerceTransport = (
  op: CommerceOp,
  payload: { args: unknown[]; market: Market },
) => Promise<unknown>;
declare function makeCommerceHandler(
  adapter: CommerceAdapter,
  o: {
    allow: CommerceOp[] /* default-deny */;
    session: (req?: Request) => SessionStore;
    validate?: Partial<Record<CommerceOp, (args: unknown[]) => void>>;
  },
): (op: CommerceOp, payload: unknown, request?: Request) => Promise<unknown>;
declare function makeRemoteAdapter<C extends Capabilities>(
  caps: C,
  transport: CommerceTransport,
  name: string,
): CommerceAdapter<C>;
// remote: strips AbortSignal (maps to server-fn abort), never sends Request; server rebuilds ctx via getRequestEvent().
// CartRef in remote mode = sentinel {adapter, v:1, data:"server"}; handler holds real ref in httpOnly cookie.
```

## 4. Primitives

### Cart

| Name                                                                    | Kind   | Signature                                                                                                                                                                                                                                                                                                                                                                                                                                        | Purpose                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `makeCartSession`                                                       | make   | `(adapter, o: { storage: CartRefStorage; market: () => Market; scopeGuard?: boolean }) => { load(); add(l); update(u); remove(ids); applyDiscount(c); removeDiscount(c); addGiftCard(c); removeGiftCard(id); setMarket(m); attachCustomer(); checkout(); peek(); dispose() }`                                                                                                                                                                    | Holds all engine normalization logic (full list below the table). In dev it throws if created on the server outside `getRequestEvent()`.                                                                                                            |
| `cookieCartRefStorage` / `localCartRefStorage` / `serverManagedCartRef` | make   | `(o?: { name?: (scope: string) => string; maxAge?; sameSite?; secure? }) => CartRefStorage`                                                                                                                                                                                                                                                                                                                                                      | Per-market-scoped ref persistence built on `@solid-primitives/storage` `cookieStorage`, which reads the request cookie during SSR. `serverManagedCartRef` is a no-op on the client, used when the handler owns an httpOnly cookie.                  |
| `projectLines`                                                          | make   | `(server: CartLine[], ops: PendingLineOp[], caps) => CartLine[]`                                                                                                                                                                                                                                                                                                                                                                                 | Pure optimistic projection of quantities and line presence. Uses `optimistic:<n>` ids, merges a new line into an existing one only when `lineMerge==="merge"` and the attributes and customizations match, and drops `cost` on any line it touches. |
| `reconcileWarnings`                                                     | make   | `(requested, before: Cart, after: Cart) => CartWarning[]`                                                                                                                                                                                                                                                                                                                                                                                        | Detects quantity clamps and dropped or not-applicable codes on engines that report nothing (Medusa, BigCommerce, Saleor).                                                                                                                           |
| `createCart`                                                            | create | `(o?) => { cart: Accessor<Cart \| null>; lines: Store<CartLine[]>; count; totals: Accessor<CartTotals \| undefined>; discountCodes; giftCards; warnings; ready: Accessor<boolean>; isLinePending(id): boolean; isCostPending(): boolean; lineError(id); add: Action; updateQuantity: Action; remove: Action; applyDiscount: Action; removeDiscount: Action; addGiftCard: Action; checkout: Action<[{ navigate?: boolean }?], CheckoutHandoff> }` | Wiring details below the table.                                                                                                                                                                                                                     |

`makeCartSession` responsibilities:

- One promise-chain queue per cart. Updates to the same line that are still queued are coalesced.
- Lazy create on first add.
- `cart-gone` clears the ref and creates a new cart.
- Discount emulation: read-modify-write in `replace` mode, a diff in `incremental` mode. A `max` of 1 produces a `discount-replaced` warning.
- `zeroQuantity: "rejects"` is mapped to remove.
- On `versioned` carts, a conflict triggers a refetch and one retry.
- Markets marked `replace` get a new cart with the lines replayed. The old ref stays under the old scope, and voucher, address and customer loss is reported as a warning.
- Adopts `partial` results.
- Primes a snapshot cache stamped with the queue sequence number, so stale snapshots are dropped.

`createCart` wiring:

- `cart` is an async `createMemo` over `session.load()`, keyed on `marketScope` and whether a session exists.
- `ssrSource: "server"` applies only when the ref is readable from a request cookie. Otherwise the first value is an SSR-stable `null`, and served readers are never flipped to pending.
- `lines = createOptimisticStore(() => cart()?.lines ?? [], [], { key: "id" })`.
- A single `createOptimistic<Set<ID>>` tracks pending lines.
- Each mutation is an `action(function*)`: it calls `affects(cart)`, projects the lines, yields the session call, records warnings, then calls `refresh(cart)` (served from the primed cache).
- Actions wait in an outbox, or are disabled, until `ready()` (the first answer has arrived) and while `isPending(cart)` is true during a market or session re-key. This prevents `OPTIMISTIC_WRITE_BEFORE_LOAD` and `OPTIMISTIC_WRITE_WHILE_LOADING`.

### Product

| Name                                        | Kind   | Signature                                                                                                                                                                                                                                      | Purpose                                                                                                                                                                                                                                     |
| ------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolveVariant`                            | make   | `(product, sel, o?: { fallback?: "none" \| "first-available" }) => Variant \| undefined`                                                                                                                                                       | Exact match by option name, no lowercasing. Returns undefined until the selection is complete.                                                                                                                                              |
| `buildOptionMatrix`                         | make   | `(product, sel) => OptionState[]`                                                                                                                                                                                                              | Builds `{selected, exists, available, variantId?, linkedProductHandle?}` for each value. `matrix` takes precedence over a variant scan. If the variant list is incomplete and there is no oracle, the result is "unknown", treated as true. |
| `decodeEncodedVariant`                      | make   | `(encoded: string) => number[][]`                                                                                                                                                                                                              | Reimplementation of Hydrogen's `v1_` decoder (MIT, credited). It lives in core so any adapter can use it, and it throws on an unknown prefix.                                                                                               |
| `selectionFromParams` / `selectionToParams` | make   | `(p: URLSearchParams, names: string[]) => Selection` / inverse                                                                                                                                                                                 | `?Color=Red&Size=M` with an allowlist of option names.                                                                                                                                                                                      |
| `createProduct`                             | create | `(lookup: Accessor<ProductLookup \| undefined>, o?: { ssrSource?; deferStream? }) => Accessor<Product \| null>`                                                                                                                                | Async memo keyed on (lookup, market, session presence). Defaults to `ssrSource:"server"` with `deferStream` on PDPs.                                                                                                                        |
| `createVariantSelection`                    | create | `(product, o?: { selected?: Accessor<Selection>; onChange?; searchParams?: boolean \| { allowed?: string[] }; fallback? }) => { selected; select(name, value); options: Accessor<OptionState[]>; variant; price; availability; canAddToCart }` | A plain `createSignal` written only from handlers, with no `ownedWrite`. Two-way URL sync uses the split `createEffect(compute, apply)` form. When resolution is `"server"`, `variant` becomes an async memo calling `resolveVariant`.      |

### Catalog

| Name                                                          | Kind   | Signature                                                                                                                                                                                                                                                                                        | Purpose                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalogQueryFromSearchParams` / `catalogQueryToSearchParams` | make   | `(p, o?: { keys? }) => CatalogQuery` / inverse                                                                                                                                                                                                                                                   | Canonical URL codec (`q`, repeated `filter`, `sort`, `after`, `price_min`, `price_max`). Server and client derive the same key from it.                                                                                                                                                                         |
| `createCatalog`                                               | create | `(base: Accessor<Partial<CatalogQuery>>, o?: { searchParams?; pageSize?; ssrSource?; fetcher?: (q, ctx) => Promise<CatalogPage> }) => { page; items; facets; dimensions; pageInfo; query; toggleFilter(token); setSort(id); setPrice(r); setTerm(t); next(); prev(); goTo?(n); reset(); sorts }` | Async memo whose `fetcher` defaults to `adapter.catalog.query`, so an Algolia or Meilisearch fetcher can supply facets for Medusa or Saleor. Any setter resets the cursor. `sorts` is filtered by context. `goTo` exists only for offset pagination. `next()` stops at `maxOffset` and sets `end:"engine-cap"`. |
| `createCatalogPages`                                          | create | `(query, o?) => { items: Store<ProductSummary[]>; facets; hasMore; loadMore: Action; isLoadingMore(); reset() }`                                                                                                                                                                                 | The first page is an async memo, rendered during SSR. Later pages are appended through an **internal `createStore`** written inside `loadMore` (internal, `ownedWrite`). It does not use a projection or an optimistic store. Changing the query resets it.                                                     |
| `createPredictiveSearch`                                      | create | `(term: Accessor<string>, o?: { debounce?; minLength? }) => Accessor<{ products; queries }>`                                                                                                                                                                                                     | `ssrSource:"client"`. The docs require a `<Loading>` ancestor. Falls back to `catalog.query({ term, first: 5 })` when the adapter has no predictive op.                                                                                                                                                         |

### Money, market, customer and wishlist

| Name                                                                                                           | Kind   | Signature                                                                                                                                                           | Purpose                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `toMoney`                                                                                                      | make   | `(i: MoneyInput) => Money`                                                                                                                                          | Lossless conversion. Minor units go through BigInt digit shifting, numbers through the shortest round-trip string, and the currency code is uppercased.                                                                                                                                                                                                                                                      |
| `moneyToMinor`, `compareMoney`, `isZeroMoney`, `discountPercent`                                               | make   | `(m, digits?) => bigint`, `(a, b) => -1\|0\|1`, …                                                                                                                   | Display-only helpers, such as a savings badge. There is no add/multiply in the public API, so totals cannot be computed on the client.                                                                                                                                                                                                                                                                       |
| `formatMoney` / `makeMoneyFormatter` / `formatPrice`                                                           | make   | `(m, { locale, currencyDisplay?, trimZeros?, min/maxFraction? }) => string`                                                                                         | Cached `Intl.NumberFormat` that receives the decimal string directly. Non-ISO codes fall back to `19.00 USDC`. A BigInt manual formatter is used if a feature probe finds that string input is unsupported.                                                                                                                                                                                                  |
| `createMoneyFormat`                                                                                            | create | `(o?: Accessor<FormatOptions>) => (m?: Money) => string`                                                                                                            | Uses the locale of the current market and returns `''` for undefined. Owns no signals.                                                                                                                                                                                                                                                                                                                       |
| `createMarket`                                                                                                 | create | `(initial: Market, o?: { cookie?: string }) => { market; markets; switchMarket: Action<[Market]> }`                                                                 | `market` is a **committed cookie-persisted signal** (createServerSafeSignal + INTERNAL_OPTIONS) that is readable during SSR. Inside `switchMarket`: `affects(cart)`, then `session.setMarket` (which may swap the ref), then a committed write of the market signal, then `refresh(cart)`. Catalog and product memos re-key from that write. Any optimistic overlay only sits on top of the committed value. |
| `createCustomer`                                                                                               | create | `() => { customer; isLoggedIn; login: Action; completeLogin: Action; register?: Action; logout: Action }`                                                           | Supports both credential login and redirect login. For redirect, the PKCE verifier and state live in the server `SessionStore`, and the code exchange runs in the handler. After any session change it runs `attachCustomer` (when the cart association is `explicit`), then `refresh(cart)` and a wishlist merge. Cart lines are never patched across a login.                                              |
| `createWishlist`                                                                                               | create | `(o?: { backend?: WishlistBackend \| "local" \| "adapter"; key? }) => { items: Accessor<WishlistItem[]>; has(p, v?); toggle: Action; add: Action; remove: Action }` | A plain internal `createStore`, not optimistic and not `transparent`. The local backend loads through `afterHydration` (rAF at call time, never `onHydrationEnd`), so SSR renders an empty list on both server and client. The engine backend is used when logged in and merges the anonymous list once.                                                                                                     |
| `makeLocalWishlistBackend`                                                                                     | make   | `(o?: { storage?; key? }) => WishlistBackend`                                                                                                                       | Framework-free local store and the merge source.                                                                                                                                                                                                                                                                                                                                                             |
| `createCommerce` / `CommerceProvider` / `useCommerce` (+ `useCart`, `useMarket`, `useCustomer`, `useWishlist`) | create | `createCommerce(o: { adapter; market; cartRefStorage?; session? }) => Commerce`                                                                                     | Built once per app and once per request on the server, with a dev guard. The provider follows `packages/analytics/src/context.ts` (createContext + createComponent).                                                                                                                                                                                                                                         |

### Testing and transport

| Name                                          | Kind               | Purpose                                                                                                                                                                             |
| --------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `makeCommerceHandler` / `makeRemoteAdapter`   | make               | Runs any adapter behind a single SolidStart `"use server"` or TanStack server function. The allowlist is default-deny, args are validated, and raw GraphQL is never passed through. |
| `makeMemoryAdapter` / `runAdapterConformance` | make (`./testing`) | Reference engine with configurable capabilities, latency and fault injection. The conformance suite works with any test runner.                                                     |

## 5. Per-engine adapter notes

**Shopify (`./shopify`)**

- **Transport:** GraphQL `POST /api/{apiVersion=2026-10}/graphql.json`. Sends only `Content-Type` plus the token header. Reads use `@inContext(country, language, buyer?)`.
- **Auth:**
  - Public token or tokenless mode in the browser (tokenless is limited to complexity 1000).
  - A private token plus `Shopify-Storefront-Buyer-IP` (read from `getRequestEvent`) in server mode only. A dev warning fires if a private token is configured while `!isServer`.
  - Customer Account API: OAuth with PKCE. The exchange runs in the BFF handler. A tunnel is needed in dev because callbacks must be HTTPS.
- **Browser vs BFF:** works in direct mode. BFF is needed for login and logged-in checkout.
- **Mapping:**
  - The ref holds the full `gid…?key=`, and `publicId` strips the key.
  - Discounts use `replace`/250. A code with `applicable:false` becomes a warning, not an error.
  - `CartWarning` maps to warnings. `ComponentizableCartLine` maps to `components`.
  - `merchandiseSubtotal` comes from `subtotalAmount`. `discount` is **absent**. `estimated` comes from the `*Estimated` flags.
  - Variant resolution is `matrix` (encodedVariantAvailability/Existence), with `variantBySelectedOptions` as the server resolver.
  - Market switching is `in-place` via `cartBuyerIdentityUpdate(countryCode)`. If the returned currency differs from the requested one, a `currency-fallback` warning is emitted.
- **Gaps:**
  - Collections have no total.
  - Root listings with filters go through `search(types:[PRODUCT])`, which limits sorts to PRICE and RELEVANCE and caps results at 1000 (`filtersWithoutCollection:"via-search"`).
  - No native wishlist. A `customer-only` metafield backend is opt-in and needs a metafield definition with Customer Account access.
  - `register` is false, because sign-up happens on the hosted page.
  - Checkout is a `redirect` re-queried at click time, with `sso=silent` appended when logged in.

**Medusa (`./medusa`)**

- **Transport:** REST over plain fetch with the `x-publishable-api-key` header. Always requests `*variants.calculated_price,+variants.inventory_quantity,+items.*`.
- **Auth:** `/auth/customer/emailpass`, which can return a token, `{location}` or `verification_required`. Registration is two steps: register, then `customer.create`, falling back to login if the email already exists. The JWT is stored in the adapter's own store (an httpOnly cookie via BFF, or `memory`), never localStorage.
- **Browser vs BFF:** direct mode by default. BFF is recommended once a customer is logged in, because customer-group prices make SSR output vary per customer.
- **Mapping:**
  - Money comes from major-unit numbers, converted by shortest round-trip, with the currency uppercased.
  - `merchandiseSubtotal` comes from `item_subtotal` (not `subtotal`).
  - `deleteLineItem` returns `{parent}`, which is normalized to a cart.
  - The `option_id` to title mapping is built internally.
  - Availability is `allow_backorder || !manage_inventory || qty > 0`.
  - Markets are regions (`in-place` via `cart.update({region_id})`), and a country maps to a region.
- **Gaps:**
  - `facets:"none"`, with `dimensions()` emitting category and collection tokens.
  - No price sort. Offset pagination with an exact count.
  - Promotions are `incremental`, and not-applicable codes are found by diffing.
  - Cart association is `explicit` via `transferCart` (verify the method).
  - Checkout is `app`. Wishlist is `false`, so the local backend is used.

**Saleor (`./saleor`)**

- **Transport:** GraphQL with `channel: (m) => slug`.
- **Auth:** `tokenCreate` returns a JWT access token (~5 min) and a refresh token. The adapter's fetch refreshes and retries on `ExpiredSignatureError`. `accountRegister` provides sign-up.
- **Browser vs BFF:** direct mode works. The refresh token is kept server-side when using BFF.
- **Mapping:**
  - Money comes from `fractionalAmount` and `fractionDigits`, never the Float. Taxes come from `TaxedMoney`, and `taxIncluded` from `displayGrossPrices`.
  - Discounts are `incremental` with max 1. Gift cards go through `addGiftCard` (same `promoCode` argument, but kept in a separate list).
  - Cart totals are fetched with a separate fragment, so line mutations don't trigger the slow tax webhook.
  - Line merging is `merge`. Zero quantity `removes`.
  - Cart association is `explicit` (`checkoutCustomerAttach`).
- **Gaps:**
  - Market switching is `replace`: a new checkout is created per channel and refs are scoped per channel. Vouchers and addresses are not replayed, which produces warnings.
  - `facets:"none"`, with attribute dimension tokens.
  - Cursor pagination (max 100 per page) with a nullable total.
  - Checkout is `app`.
  - Verify `checkoutRemovePromoCode`.

**Vendure (`./vendure`)**

- **Transport:** GraphQL with a `vendure-token` channel header and `?languageCode`/`?currencyCode`. The currency is validated against `availableCurrencyCodes` (GHSA-wm63-7627-ch33).
- **Auth:** `login` and `registerCustomerAccount` share the cart's session token. In bearer mode the `vendure-auth-token` header is captured from **every** response and written to the `SessionStore` (cookie). During SSR the handler forwards the cookie and captures the rotation.
- **Browser vs BFF:** cookie mode across origins needs `SameSite=None` and CORS credentials. Bearer via BFF is the recommended default.
- **Mapping:**
  - `identity:"session"` and `createEmpty:false`, so the first `addItemToOrder` creates the order.
  - `ErrorResult` maps to `CommerceError`, and `InsufficientStockError` maps to `partial`.
  - Integer money uses the `precision` from config. A dev warning fires when it differs from the currency's ISO digits.
  - Native facets with counts. Offset pagination with `totalItems`.
  - `stockLevel` maps to `level`.
- **Gaps:**
  - Cart association is `merge-on-login`, so there is no attach op and the cart is always refetched after login.
  - Check whether the active order follows a currency change. If not, use `replace`.
  - Checkout is `app`. No wishlist.

**BigCommerce (`./bigcommerce`, `./bigcommerce/server`)**

- **Transport:** GraphQL Storefront API.
- **Browser vs BFF:**
  - The browser adapter is **client-only** and anonymous: catalog, anonymous cart, coupons and `createCartRedirectUrls`, using a storefront token. That token allows at most 2 CORS origins, and every token must have origins from 2027-03-31.
  - **SSR always goes through `./bigcommerce/server`**, because storefront tokens are deprecated for server-to-server calls. The server side uses a private token and the customer access token from an httpOnly cookie, and sends `X-BC-Error-On-Invalid-Customer-Access-Token: true`.
  - Login, register, wishlist and `assignCartToCustomer` run on the server only (`environment` is server-only for customer ops).
- **Mapping:**
  - Money comes from `{value: number}` using the shortest round-trip conversion.
  - Variant options become the selection. Modifiers become typed `customizations`.
  - `createEmpty:false`.
  - Coupons apply through the checkout entity (`incremental`, max 1, verify). Market switching is `in-place` via `updateCartCurrency` with `marketSwitchDropsDiscounts:true`.
  - Concurrency is `last-write-wins`, made safe by the session queue.
- **Gaps:**
  - Cursor pagination. Facets come from merchant settings (`dynamic`).
  - Checkout is a single-use `redirect` or `embedded` URL, never cached and never fetched during SSR.
  - Verify the line update/delete mutation names and the coupon mutations.

**commercetools (`./commercetools` = remote client only, `./commercetools/server`)**

- **Browser vs BFF:** **BFF only in v1.** The SPA mode is dropped, because every token needs client_id and secret, and commercetools recommends middleware.
- **Transport and auth (server):**
  - The handler mints and caches client-credentials, anonymous and password tokens.
  - The refresh token, `anonymousId` and cart `version` live in `SessionStore` (httpOnly).
- **Mapping:**
  - Concurrency is `versioned`: updates are batched into `actions[]`, and a 409 triggers a refetch and one retry inside the handler.
  - Money comes from `centAmount` and `fractionDigits`, or `preciseAmount`.
  - Variant price is set only when the price selection (`priceCurrency`/`priceCountry`/`priceCustomerGroup`/`priceChannel`) is sent; otherwise `price` stays undefined.
  - Option axes come from `optionAttributes: string[]` config. Without it, `options` is `[]` and resolution falls back to the variant list by id.
  - Slugs use locale projection.
  - Removing a discount code resolves the code to its reference id.
- **Search:**
  - Product Search (ids) is followed by `product-projections?where=id in (...)`, re-sorted into search order.
  - Facets are `declared` through config.
  - Offset pagination with `maxOffset:10000`.
- **Market and customer:**
  - Market switching is `replace` (replicate into the new currency).
  - Cart association is `merge-on-login`.
  - `register` uses `/me/signup`.
- **Gaps:** checkout is a `session`, created on the server with `manage_sessions`. The app loads the CT Checkout SDK, which is documented but not wrapped. The wishlist uses `native` shopping lists.

## 6. Package layout and subpath exports

````
packages/commerce/
  package.json  deno.jsonc  tsconfig.json  LICENSE  README.md (frontmatter; one ```ts // Type // Example box per primitive; capability matrix table)
  src/
    index.ts                     # core + reactive only, zero adapter code
    types.ts  errors.ts  adapter.ts (Capabilities, defineAdapter)
    money.ts  format.ts          # toMoney, compare, formatMoney (+cache, BigInt fallback)
    market.ts                    # marketScope, createMarket
    cart/session.ts  cart/storage.ts  cart/project.ts  cart/reconcile.ts  cart/create.ts
    product/variants.ts  product/encoded-variant.ts  product/create.ts
    catalog/params.ts  catalog/create.ts   # createCatalog, createCatalogPages, createPredictiveSearch
    customer.ts  wishlist.ts  context.ts
    transport.ts                 # makeCommerceHandler, makeRemoteAdapter, SessionStore
    internal/gql.ts  internal/http.ts  internal/request-guard.ts
    adapters/shopify/{index,documents,map,customer-account,wishlist-metafield}.ts
    adapters/medusa/{index,map,regions}.ts
    adapters/saleor/{index,documents,map}.ts
    adapters/vendure/{index,documents,map,session-token}.ts
    adapters/bigcommerce/{index,server,documents,map}.ts
    adapters/commercetools/{index,server,auth,search,map}.ts
    testing/{index,memory-adapter,conformance,fixtures}.ts
  test/ … (see §8)
  stories/commerce.stories.tsx  stories/examples/{cart-drawer,pdp,plp-facets,market-switcher}.tsx  stories/readme.ts
.changeset/commerce-initial.md   ("@solid-primitives/commerce": minor)
````

The `exports` entries follow the `packages/analytics/package.json` shape:

```jsonc
"exports": {
  ".":                       { "import": { "@solid-primitives/source": "./src/index.ts", "types": "./dist/index.d.ts", "default": "./dist/index.js" } },
  "./testing":               { "import": { "@solid-primitives/source": "./src/testing/index.ts", "types": "./dist/testing/index.d.ts", "default": "./dist/testing/index.js" } },
  "./shopify":               { "import": { "@solid-primitives/source": "./src/adapters/shopify/index.ts", "types": "./dist/adapters/shopify/index.d.ts", "default": "./dist/adapters/shopify/index.js" } },
  "./medusa":                { /* same shape → src/adapters/medusa/index.ts */ },
  "./saleor":                { /* … */ },
  "./vendure":               { /* … */ },
  "./bigcommerce":           { /* → src/adapters/bigcommerce/index.ts */ },
  "./bigcommerce/server":    { /* → src/adapters/bigcommerce/server.ts */ },
  "./commercetools":         { /* → src/adapters/commercetools/index.ts (remote client + caps) */ },
  "./commercetools/server":  { /* → src/adapters/commercetools/server.ts */ }
},
"tsdown": { "entry": "src/**/*.{ts,tsx}", "outDir": "dist" },
"primitive": { "name": "commerce", "stage": 0, "category": "Utilities", "list": ["createCommerce", "CommerceProvider", "useCommerce", "createCart", "makeCartSession", "createProduct", "createVariantSelection", "createCatalog", "createCatalogPages", "createPredictiveSearch", "createMarket", "createMoneyFormat", "formatMoney", "toMoney", "createCustomer", "createWishlist", "defineAdapter", "makeCommerceHandler", "makeRemoteAdapter"] },
"dependencies": { "@solid-primitives/utils": "workspace:^", "@solid-primitives/storage": "workspace:^", "@solid-primitives/url": "workspace:^" },
"peerDependencies": { "solid-js": "catalog:peer", "@solidjs/web": "catalog:peer" },
"devDependencies": { "solid-js": "catalog:", "@solidjs/web": "catalog:" }
```

`deno.jsonc` mirrors the export map against `src`. The root `tsdown.config.ts` already emits every file under `src/**`, so no build change is needed. There are no vendor SDKs and no `graphql` peer dependency.

## 7. Reuse of existing repo packages

| What                                                                                                                 | Path                                                                                                                                                   | Use                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `INTERNAL_OPTIONS`, `createServerSafeSignal`, `tryOnCleanup`, `afterHydration`, `access`/`MaybeAccessor`, `isServer` | `/Users/ddibiase/Projects/solid-primitives/packages/utils/src/index.ts`                                                                                | Internal signals (only the market signal and the catalog-pages store use `ownedWrite`), plus deferred local wishlist loading |
| `cookieStorage`, `makePersisted`                                                                                     | `/Users/ddibiase/Projects/solid-primitives/packages/storage/src/cookies.ts`, `.../storage/src/persisted.ts`                                            | `cookieCartRefStorage`, the market cookie, and the local wishlist backend                                                    |
| `createSearchParams`, `createLocationSearchParams`, `setLocationFallback`                                            | `/Users/ddibiase/Projects/solid-primitives/packages/url/src/searchParams.ts`, `.../url/src/location.ts`                                                | URL sync for selection and catalog                                                                                           |
| Provider shape                                                                                                       | `/Users/ddibiase/Projects/solid-primitives/packages/analytics/src/context.ts`                                                                          | `CommerceProvider` / `useCommerce`                                                                                           |
| make/create plus relay precedent                                                                                     | `/Users/ddibiase/Projects/solid-primitives/packages/analytics/src/analytics.ts`, `.../analytics/src/relay.ts`, `.../analytics/src/relay/solidstart.ts` | `makeCommerceHandler` / `makeRemoteAdapter`, with SolidStart and TanStack recipes in the README                              |
| Mutation template (affects, then optimistic, then yield, then refresh)                                               | `/Users/ddibiase/Projects/solid-primitives/packages/graphql/src/index.ts` (`createGraphQLMutation`, ~L178)                                             | **Pattern only**, not a dependency (avoids the `graphql` peer)                                                               |
| Exports, optional peer and package.json shape                                                                        | `/Users/ddibiase/Projects/solid-primitives/packages/analytics/package.json`, `.../storage/package.json`, `.../collections/deno.jsonc`                  | Scaffold. Do not use `template/` (stale) or `pnpm new-package`.                                                              |
| Hydration harness                                                                                                    | `/Users/ddibiase/Projects/solid-primitives/scripts/test-utils/hydration-harness.ts`                                                                    | `hydration.test.tsx`                                                                                                         |
| Manifest check                                                                                                       | `/Users/ddibiase/Projects/solid-primitives/scripts/verify-published-manifests.ts`                                                                      | Confirms no undeclared imports from any subpath                                                                              |

Not used:

- `packages/fetch` and `packages/resource`: unmigrated.
- `packages/action-helpers`: does not exist.
- `packages/collections`: its optimistic set is unsuitable for a wishlist that restores from storage.
- `packages/queue`: a ~20-line promise chain with coalescing inside `cart/session.ts` is simpler than adapting `makeQueue`.

## 8. Testing strategy

1. **Pure kernel tests** (`money`, `encoded-variant`, `variants`, `params`, `project`, `reconcile`):
   - `toMoney` table covering `"29.999"`, Medusa `10.5`, CT 1999/2 and highPrecision 1999999/5, Saleor fractional, Vendure precision 2 and 3, BigCommerce `0.1+0.2`-style floats, JPY, KWD and USDC.
   - Formatter snapshots per locale, including the BigInt fallback.
   - `decodeEncodedVariant` against Hydrogen's published vectors.
2. **`makeCartSession` against `makeMemoryAdapter` across every capability permutation:**
   - replace vs incremental discounts, and max 1
   - `zeroQuantity` rejects
   - `createEmpty:false`
   - `identity:"session"` with ref rotation
   - `versioned` conflicts injected, then retried
   - `replace` market replay, with warnings for lost vouchers
   - `partial` adoption
   - silent clamps reported through `reconcileWarnings`
   - `cart-gone` recovery
   - 10 rapid updates coalesce into one call
   - stale snapshots are dropped
   - dev throw when created at module scope on the server
3. **Reactive tests** (signals outside `createRoot`, `flush()`, actions via `runWithOwner(null, …)`):
   - Optimistic quantity appears immediately and is replaced by the server value.
   - A throw reverts. A clamp produces a warning and the server value.
   - `isCostPending` is true during the action and false after.
   - Add before the first load is queued, with no `OPTIMISTIC_WRITE_BEFORE_LOAD`.
   - Add during a market switch or login is gated, with no `OPTIMISTIC_WRITE_WHILE_LOADING`.
   - The market does not snap back after `switchMarket`.
   - `createCatalogPages` append survives transition end.
   - `createVariantSelection` with an async server resolver.
4. **`server.test.ts` (`--mode ssr`):**
   - The cart ref is read from a mocked request cookie.
   - No actions run and `checkout` is never called.
   - `createPredictiveSearch` without `Loading` throws the documented error.
   - The serialized payload is scanned for the Shopify `?key=` marker, customer tokens, and CT `version`/`anonymousId`, and none must appear.
5. **`hydration.test.tsx`** using the harness (rebuild dist first):
   - id and value parity for cart, PDP and PLP
   - an empty `consoleMessages`
   - the local wishlist renders an empty list on both sides, then loads after hydration
6. **Adapter conformance.** `runAdapterConformance(name, make, fixtures)` runs against **every** adapter and the memory adapter. It uses recorded JSON under `test/fixtures/<engine>/` replayed through an injected `fetch`, matched by GraphQL operation name or REST method and path. It asserts:
   - money is never a float
   - refs round-trip and `publicId` holds no secret
   - quantity 0 behaves as declared
   - discount applicability and warnings
   - cursor stability, and offset caps honoured
   - declared capabilities match observed behaviour (sorts, `goTo`, `createEmpty`)
   - warnings vs thrown errors, including the partial case
   - HTTP-200 GraphQL `errors[]` map to `transport`
   - the checkout handoff shape

   Per-engine request-shape assertions:
   - Shopify sends no extra headers and places `@inContext` correctly.
   - The Medusa `fields` string.
   - The CT `version` in the request body.
   - Vendure token capture.
   - BigCommerce `X-BC-Error…`.

   Handler tests: ops outside the allowlist are rejected, and secrets never appear in responses.

7. **Optional `pnpm test:live`**, gated on environment variables (Shopify demo store, Medusa and Vendure in Docker). Not run in CI by default.
8. **Repo checks:** `pnpm -w build`, `pnpm test`, `pnpm lint`, `pnpm format:check`, `pnpm verify:manifests`, `pnpm measure commerce` (per-subpath sizes), and `pnpm jsr:sync-versions:check`.

## 9. Phased delivery

- **0.1 (stage 0):**
  - The full core and reactive layer: cart, product, catalog, money, market, customer (interface plus memory implementation), the local wishlist, and transport.
  - `./testing` with conformance.
  - **`./shopify` and `./medusa`.** They sit at opposite ends of most axes: cursor vs offset, matrix vs client variant resolution, redirect vs app checkout, replace vs incremental discounts, and PKCE vs credential login.
  - Stories run on the memory adapter. A SolidStart BFF example covers Shopify private-token and logged-in checkout.
  - The adapter interface is marked `@experimental`.
- **0.2:**
  - `./vendure` (session identity, `partial`, precision) and `./saleor` (per-channel `replace`, gift cards, JWT refresh).
  - The Shopify metafield wishlist backend.
  - Freeze `CommerceAdapter` once four engines pass conformance with no core special cases.
- **0.3:**
  - `./bigcommerce` plus `/server` (customizations, single-use redirect, server-only SSR).
  - `./commercetools` plus `/server` (token cache, versioned, two-step search, declared facets, session handoff, shopping-list wishlist).
- **1.0 (stage 1):**
  - README capability matrix and an "add an engine" guide (`defineAdapter` plus conformance).
  - Live smoke runs. JSR create and link.
- **Deferred past v1:**
  - headless checkout-flow primitives (shipping and payment steps for Medusa, Saleor and Vendure)
  - a CT Checkout SDK wrapper
  - selling plans and subscriptions UI
  - B2B and company pricing
  - nested bundle editing
  - search-provider adapters (Algolia, Meilisearch) shipped as `fetcher`s

## 10. Open risks

1. **Scope:** six adapters means maintaining six SDKs, and engine APIs keep drifting. Recent examples:
   - Shopify ships a new API version every quarter.
   - Saleor 3.2x deprecated many fields.
   - commercetools Projection Search can't be enabled on projects created after 2026-08-31.
   - BigCommerce storefront tokens need allowed origins from 2027-03-31.

   Mitigations: pinned versions, fixtures, maturity labels for each adapter, and the option to split the enterprise adapters into their own packages.

2. **Solid 2 optimistic semantics need experimental confirmation on the current 2.0.x:**
   - Does the primed-cache `refresh()` land before the optimistic revert?
   - Does the outbox gating hold under market and login re-keys?
   - Does `affects()` stay pending only inside real actions?
3. **Unverified engine facts.** Introspect each before writing its adapter:
   - BigCommerce line, coupon and coupon-cardinality mutations
   - Saleor `checkoutRemovePromoCode`
   - Medusa `transferCart` and the checkout sub-step names
   - Vendure currency on an existing active order, and its merge rules
   - Shopify duplicate-line merge on `cartLinesAdd`
4. **Money precision:** Vendure precision is set in config and can't be discovered from the API, so a wrong value misprices by 10x (mitigated by a dev warning). Passing a decimal string to `Intl` depends on NumberFormat v3, with the BigInt fallback as backup.
5. **Secrets:**
   - In direct mode the Shopify cart-key cookie is readable from JS, the same trade-off Hydrogen makes (documented).
   - An over-broad BFF allowlist could expose private-token power, including BigCommerce impersonation.
   - `isServer ? privateCfg : publicCfg` patterns must read secrets from server-only env, which the docs must spell out.
6. **Hydration with auth-dependent prices** (Medusa and BigCommerce customer groups, Shopify buyer context): memos are keyed by session presence, and shared HTML caches must vary on the session cookie.
7. **Shopify Customer Account:** HTTPS-only callbacks make local dev and stories harder. Stories use the memory adapter.
8. **Expectations:** Medusa, Saleor and Vendure users get an `app` handoff, not a full checkout. Sign-up on Shopify happens on the hosted page (`register:false`). Both need to be prominent in the README.
9. **Lossy normalization at the edges:** Saleor and CT market replay, BigCommerce currency switches dropping coupons, CT option axes depending on config, and BigCommerce file modifiers needing an upload step outside v1. All of these surface as warnings or as capabilities, never as invented data.
