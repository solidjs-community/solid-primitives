<p>
  <img width="100%" src="https://assets.solidjs.com/banner?type=Primitives&background=tiles&project=Commerce" alt="Solid Primitives Commerce">
</p>

# @solid-primitives/commerce

Storefront primitives that work with any commerce engine: cart, product variants, catalog and search, money, markets, customer and wishlist. Shopify and Medusa adapters are included.

You write the storefront once against a small normalized model. Each engine is a thin **adapter** that maps its API onto that model. Engines differ in what they can do, so an adapter also declares typed **capabilities** instead of pretending every engine behaves the same. The primitives read those capabilities, and the cart session fills the gaps it can: for example, it emulates the discount model, creates the cart lazily, and replays lines into a new cart when switching to a market that needs one.

- [Adapters](#adapters): [`shopifyAdapter`](#shopifyadapter), [`medusaAdapter`](#medusaadapter), [`makeMemoryAdapter`](#makememoryadapter)
- Setup: [`CommerceProvider` / `createCommerce`](#commerceprovider--createcommerce)
- Cart: [`useCart`](#usecart), [`makeCartSession`](#makecartsession), [cart ref storage](#cart-ref-storage)
- Product: [`createProduct`](#createproduct), [`createVariantSelection`](#createvariantselection), [`resolveVariant` / `buildOptionMatrix`](#resolvevariant--buildoptionmatrix)
- Catalog: [`createCatalog`](#createcatalog), [`createCatalogPages`](#createcatalogpages), [`createPredictiveSearch`](#createpredictivesearch)
- Money and markets: [`toMoney`](#tomoney), [`formatMoney` / `createMoneyFormat`](#formatmoney--createmoneyformat), [`useMarket`](#usemarket)
- Customer: [`createCustomer`](#createcustomer), [`createWishlist`](#createwishlist)
- Server: [`makeCommerceHandler` / `makeRemoteAdapter`](#makecommercehandler--makeremoteadapter)
- [Writing an adapter](#writing-an-adapter)

> [!WARNING]
> The adapter interface (`CommerceAdapter`, `Capabilities`) is **experimental** and may change before 1.0. The primitives' public API is stable within a minor version.

## Installation

```sh
npm install @solid-primitives/commerce
# or
yarn add @solid-primitives/commerce
# or
pnpm add @solid-primitives/commerce
```

## Principles

- **Honest types.** A field an engine cannot supply is optional and stays `undefined`; it is never faked. For example, Shopify returns no cart-level discount total, so `totals.discount` is absent there.
- **Money is never summed in the browser.** `Money` is an exact decimal string (`{ amount: "19.99", currencyCode: "USD" }`). Line quantities update optimistically, but totals only ever come from the engine. While a mutation is in flight they report as pending (`cart.isCostPending()`).
- **Warnings, not exceptions.** Non-fatal engine notices come back as `CartWarning`s: a clamped quantity, a code that doesn't apply, a currency fallback. Only real failures throw a `CommerceError`.
- **Credentials stay out of state.** Cart keys, session tokens and versions live in the opaque `CartRef` (or a server `SessionStore`). They never appear on `Cart`, in memo values or in hydration data.

## Adapters

Adapters ship as subpath exports, so you only bundle the engine you use. They call each engine's API with plain `fetch`: there are no vendor SDKs, and you can pass your own `fetch` (for tests, edge runtimes or a proxy).

| Capability         | `makeMemoryAdapter`       | `shopifyAdapter`                       | `medusaAdapter`                  |
| ------------------ | ------------------------- | -------------------------------------- | -------------------------------- |
| Checkout handoff   | `redirect` (configurable) | `redirect` (hosted checkout)           | `app` (your own checkout route)  |
| Discount codes     | replace, up to 5          | replace, up to 250                     | incremental                      |
| Variant resolution | client                    | matrix (encoded availability) + server | client                           |
| Catalog pagination | cursor                    | cursor                                 | offset                           |
| Facets             | dynamic, with counts      | dynamic (Search & Discovery filters)   | none: category/collection tokens |
| Markets            | list                      | list (localization)                    | list (regions)                   |
| Customer login     | credentials               | not in 0.1 (needs OAuth on a server)   | credentials                      |
| Wishlist           | native                    | local only                             | local only                       |

> [!NOTE]
> **Medusa has no hosted checkout.** `cart.checkout()` returns `{ kind: "app" }`, and your app renders its own checkout route. Headless checkout steps (address, shipping, payment) are planned for a later release.
>
> **Shopify customer login is not in 0.1.** Shopify's Customer Account API needs an OAuth (PKCE) flow on a server. Until then, sign-up and login happen on Shopify's hosted pages.

### `shopifyAdapter`

```tsx repl
import { render } from "@solidjs/web";
import { For, Loading } from "solid-js";
import {
  CommerceProvider,
  createMoneyFormat,
  createProduct,
  createVariantSelection,
  useCart,
} from "@solid-primitives/commerce";
import { shopifyAdapter } from "@solid-primitives/commerce/shopify";

function Product() {
  const product = createProduct(() => ({ slug: "men-t-shirt" }));
  const selection = createVariantSelection(product);
  const cart = useCart();
  const fmt = createMoneyFormat();
  return (
    <Loading fallback={<p>Loading from mock.shop…</p>}>
      <h3>{product()?.title}</h3>
      <For each={selection.options()}>
        {option => (
          <p>
            <For each={option.values}>
              {v => (
                <button
                  disabled={!v.available}
                  style={{ "font-weight": v.selected ? "bold" : "normal" }}
                  onClick={() => selection.select(option.name, v.value.label)}
                >
                  {v.value.label}
                </button>
              )}
            </For>
          </p>
        )}
      </For>
      <button
        disabled={!selection.canAddToCart()}
        onClick={() => cart.add({ merchandiseId: selection.variant()!.id, quantity: 1 })}
      >
        Add to cart · {fmt(selection.price())}
      </button>
      <p>
        Cart: {cart.count()} · {fmt(cart.totals()?.total)}
      </p>
    </Loading>
  );
}

// mock.shop is Shopify's public demo store (no token needed). It sells in Canada, in CAD.
render(
  () => (
    <CommerceProvider
      adapter={shopifyAdapter({ storeDomain: "mock.shop" })}
      market={{ country: "CA", language: "en", currencyCode: "CAD" }}
    >
      <Product />
    </CommerceProvider>
  ),
  document.getElementById("app")!,
);
```

```ts
// Type
import { shopifyAdapter } from "@solid-primitives/commerce/shopify";

function shopifyAdapter(options: {
  storeDomain: string; // "my-store.myshopify.com"
  storefrontToken?: string; // public Storefront API token (safe in the browser)
  privateToken?: string; // server only
  buyerIp?: () => string | undefined; // forwarded with the private token
  apiVersion?: string; // default "2026-10"
  fetch?: typeof fetch;
  includeRaw?: boolean; // attach the raw GraphQL payload as `raw`
  variantsFirst?: number;
  pageSize?: number;
}): CommerceAdapter;

// Example
const adapter = shopifyAdapter({
  storeDomain: "my-store.myshopify.com",
  storefrontToken: import.meta.env.VITE_SHOPIFY_PUBLIC_TOKEN,
});
```

Every query is sent with `@inContext(country, language)` from the current market. Try it without a store against `storeDomain: "mock.shop"`, Shopify's public demo (see the _Shopify storefront_ story).

### `medusaAdapter`

```ts
// Type
import { medusaAdapter } from "@solid-primitives/commerce/medusa";

function medusaAdapter(options: {
  baseUrl: string; // your Medusa v2 server
  publishableKey: string; // sent as x-publishable-api-key
  regionForMarket?: (market: Market, regions: MedusaRegion[]) => string | undefined;
  auth?: "session-store" | "memory"; // where the customer token lives
  checkoutPath?: string; // path returned in the `app` checkout handoff
  fetch?: typeof fetch;
  includeRaw?: boolean;
  pageSize?: number;
}): CommerceAdapter;

// Example
const adapter = medusaAdapter({
  baseUrl: "https://api.my-store.com",
  publishableKey: import.meta.env.VITE_MEDUSA_PUBLISHABLE_KEY,
});
```

Markets map to Medusa regions by country. The customer token is never written to `localStorage`.

### `makeMemoryAdapter`

```ts
// Type
import { makeMemoryAdapter, sampleProducts } from "@solid-primitives/commerce/testing";

function makeMemoryAdapter(options?: {
  products?: Product[]; // default: six sample products with Size/Color options
  capabilities?: DeepPartial<Capabilities>; // emulate any engine's behavior
  latency?: number | ((op: CommerceOp) => number);
  discountCodes?: Record<string, { percent: number } | false>; // default SAVE10, SAVE20
  faults?: (op: CommerceOp, args: unknown[]) => CommerceError | undefined;
  // ...stock, markets, customers
}): CommerceAdapter;

// Example: prototypes, stories and tests without a backend
const adapter = makeMemoryAdapter({ latency: 300 });
```

## `CommerceProvider` / `createCommerce`

`createCommerce` builds one commerce instance: the market, the cart session and the cart. `CommerceProvider` creates one and puts it in context. On the server, build one per request.

```ts
// Type
function CommerceProvider(props: {
  adapter: CommerceAdapter;
  market: Market | (() => Market); // { country?, language?, currencyCode?, channel? }
  cartRefStorage?: CartRefStorage; // default: a cookie per market
  session?: SessionStore; // server-side credentials (cookies)
  marketCookie?: string | false; // persist the chosen market; default "commerce_market"
  children: JSX.Element;
}): JSX.Element;
function createCommerce(options: CreateCommerceOptions): Commerce;
function useCommerce(): Commerce; // adapter, capabilities, market, cart, session…

// Example
<CommerceProvider adapter={adapter} market={{ country: "US", language: "en", currencyCode: "USD" }}>
  <App />
</CommerceProvider>;
```

## `useCart`

The cart is an async memo over the engine's cart. Lines are an optimistic store: quantities change immediately and settle on the engine's answer. Mutations are Solid actions; they wait until the cart has loaded, and pause while the market or login changes.

```tsx repl
import { render } from "@solidjs/web";
import { For, Loading } from "solid-js";
import { CommerceProvider, createMoneyFormat, useCart } from "@solid-primitives/commerce";
import { makeMemoryAdapter } from "@solid-primitives/commerce/testing";

function Cart() {
  const cart = useCart();
  const fmt = createMoneyFormat();
  return (
    <Loading fallback={<p>Loading cart…</p>}>
      <button onClick={() => cart.add({ merchandiseId: "var_hoodie_m_grey", quantity: 1 })}>
        Add a hoodie (3 in stock)
      </button>
      <For each={cart.lines}>
        {line => (
          <p>
            {line.title} × {line.quantity}{" "}
            <button onClick={() => cart.updateQuantity(line.id, line.quantity - 1)}>−</button>
          </p>
        )}
      </For>
      {/* Totals come from the engine and dim while it recomputes them. */}
      <p style={{ opacity: cart.isCostPending() ? 0.4 : 1 }}>Total: {fmt(cart.totals()?.total)}</p>
      <For each={cart.warnings()}>{w => <p>⚠️ {w.message}</p>}</For>
    </Loading>
  );
}

// An in-memory engine with 400ms of latency, so the pending states are visible.
render(
  () => (
    <CommerceProvider
      adapter={makeMemoryAdapter({ latency: 400 })}
      market={{ country: "US", currencyCode: "USD" }}
    >
      <Cart />
    </CommerceProvider>
  ),
  document.getElementById("app")!,
);
```

```ts
// Type
interface CartApi {
  cart: Accessor<Cart | null>; // null until the first add
  lines: Store<CartLine[]>; // optimistic
  count: Accessor<number>; // sum of optimistic quantities
  totals: Accessor<CartTotals | undefined>; // engine values only
  discountCodes: Accessor<DiscountCode[]>;
  giftCards: Accessor<GiftCard[]>;
  warnings: Accessor<CartWarning[]>; // from the last mutation
  ready: Accessor<boolean>;
  isLinePending(id: ID): boolean;
  isCostPending(): boolean; // totals are being recomputed
  lineError(id: ID): CommerceError | undefined;
  add(input: LineInput | LineInput[], preview?: Partial<CartLine>): Promise<CartMutationResult>;
  updateQuantity(id: ID, quantity: number): Promise<CartMutationResult>; // 0 removes
  remove(id: ID): Promise<CartMutationResult>;
  applyDiscount(code: string): Promise<CartMutationResult>;
  removeDiscount(code: string): Promise<CartMutationResult>;
  addGiftCard(code: string): Promise<CartMutationResult>;
  removeGiftCard(id: ID): Promise<CartMutationResult>;
  checkout(options?: { navigate?: boolean }): Promise<CheckoutHandoff>;
}

// Example
const cart = useCart();
const fmt = createMoneyFormat();

<Loading fallback="Loading cart…">
  <For each={cart.lines}>
    {line => (
      <div>
        {line.title} × {line.quantity}
        <button onClick={() => cart.updateQuantity(line.id, line.quantity + 1)}>+</button>
      </div>
    )}
  </For>
  <p style={{ opacity: cart.isCostPending() ? 0.5 : 1 }}>Total: {fmt(cart.totals()?.total)}</p>
  <button onClick={() => cart.checkout()}>Checkout</button>
</Loading>;
```

`checkout()` asks the engine at click time (hosted checkout URLs can be single-use). For a `redirect` handoff it navigates there unless you pass `{ navigate: false }`.

## `makeCartSession`

The non-reactive core of the cart, usable outside Solid (workers, scripts, other frameworks). It serializes mutations into one queue per cart, merges queued quantity updates to the same line, creates the cart lazily, recovers when a cart expires, retries once on version conflicts, emulates the engine's discount model, and replays lines when a market change needs a new cart.

```ts
// Type
function makeCartSession(
  adapter: CommerceAdapter,
  options: { storage: CartRefStorage; market: () => Market; session?: SessionStore },
): CartSession; // load, add, update, remove, applyDiscount, setMarket, checkout, peek, dispose

// Example
const session = makeCartSession(adapter, { storage: memoryCartRefStorage(), market: () => US });
const { cart, warnings } = await session.add([
  { merchandiseId: "gid://shopify/ProductVariant/1", quantity: 2 },
]);
```

### Cart ref storage

Where the opaque cart handle is kept, scoped per market.

```ts
// Type
interface CartRefStorage {
  get(scope: string): CartRef | null;
  set(scope: string, ref: CartRef | null): void;
}
function cookieCartRefStorage(options?): CartRefStorage; // default; readable during SSR
function localCartRefStorage(options?): CartRefStorage; // client only
function memoryCartRefStorage(): CartRefStorage; // tests and stories
function serverManagedCartRef(): CartRefStorage; // the server handler owns an httpOnly cookie

// Example
<CommerceProvider adapter={adapter} market={US} cartRefStorage={localCartRefStorage()}>
```

## `createProduct`

```ts
// Type
function createProduct(
  lookup: Accessor<ProductLookup | undefined>, // { slug } or { id }
  options?: { ssrSource?: "server" | "hybrid" | "client"; deferStream?: boolean },
): Accessor<Product | null>; // null when not found

// Example
const product = createProduct(() => ({ slug: params.handle }));

<Loading fallback="Loading…">
  <Show when={product()} fallback={<NotFound />}>
    {p => <h1>{p().title}</h1>}
  </Show>
</Loading>;
```

## `createVariantSelection`

Resolves the selected options to a variant, and reports, for each option value, whether choosing it leads to a combination that exists and is available. On Shopify this uses the engine's encoded availability matrix, so it is accurate even when the variant list is truncated.

```tsx repl
import { render } from "@solidjs/web";
import { For, Loading } from "solid-js";
import {
  CommerceProvider,
  createMoneyFormat,
  createProduct,
  createVariantSelection,
} from "@solid-primitives/commerce";
import { makeMemoryAdapter } from "@solid-primitives/commerce/testing";

function Product() {
  const product = createProduct(() => ({ slug: "classic-tee" }));
  const selection = createVariantSelection(product);
  const fmt = createMoneyFormat();
  return (
    <Loading fallback={<p>Loading…</p>}>
      <For each={selection.options()}>
        {option => (
          <p>
            {option.name}:{" "}
            <For each={option.values}>
              {v => (
                // Values that lead to a sold-out combination (L / White) are struck through.
                <button
                  style={{ "text-decoration": v.available ? "none" : "line-through" }}
                  onClick={() => selection.select(option.name, v.value.label)}
                >
                  {v.value.label}
                </button>
              )}
            </For>
          </p>
        )}
      </For>
      <p>
        {selection.variant()?.title}: {fmt(selection.price())} ·{" "}
        {selection.canAddToCart() ? "in stock" : "sold out"}
      </p>
    </Loading>
  );
}

render(
  () => (
    <CommerceProvider adapter={makeMemoryAdapter()} market={{ country: "US", currencyCode: "USD" }}>
      <Product />
    </CommerceProvider>
  ),
  document.getElementById("app")!,
);
```

```ts
// Type
function createVariantSelection(
  product: Accessor<Product | null | undefined>,
  options?: {
    selected?: Accessor<Selection>; // controlled mode
    onChange?: (selection: Selection) => void;
    searchParams?: boolean | { allowed?: string[] }; // sync ?Color=Red&Size=M
    fallback?: "none" | "first-available";
  },
): {
  selected: Accessor<Selection>; // { Color: "Red", Size: "M" }
  select(name: string, value: string): void;
  options: Accessor<OptionState[]>; // per value: selected, exists, available, variantId
  variant: Accessor<Variant | undefined>;
  price: Accessor<Money | undefined>;
  availability: Accessor<Availability | undefined>;
  canAddToCart: Accessor<boolean>;
};

// Example
const selection = createVariantSelection(product, { searchParams: true });

<For each={selection.options()}>
  {option => (
    <For each={option.values}>
      {v => (
        <button
          aria-pressed={v.selected}
          disabled={!v.available}
          onClick={() => selection.select(option.name, v.value.label)}
        >
          {v.value.label}
        </button>
      )}
    </For>
  )}
</For>;
```

### `resolveVariant` / `buildOptionMatrix`

The pure functions behind `createVariantSelection`, for use anywhere.

```ts
// Type
function resolveVariant(
  product: Product,
  selection: Selection,
  options?: { fallback?: "none" | "first-available" },
): Variant | undefined;
function buildOptionMatrix(product: Product, selection: Selection): OptionState[];
function defaultSelection(product: Product): Selection; // first available variant

// Example
const variant = resolveVariant(product, { Size: "M", Color: "Black" });
```

## `createCatalog`

A paginated product listing with filters, sort and search. Filter values are opaque tokens taken from the engine's facets (or `dimensions` on engines without facets), so the same UI works on every engine. Any change other than paging resets the cursor.

```tsx repl
import { render } from "@solidjs/web";
import { For, Loading } from "solid-js";
import { CommerceProvider, createCatalog, formatPrice } from "@solid-primitives/commerce";
import { makeMemoryAdapter } from "@solid-primitives/commerce/testing";

function Listing() {
  const catalog = createCatalog(() => ({}), { pageSize: 3 });
  return (
    <Loading fallback={<p>Loading…</p>}>
      <For each={catalog.sorts()}>
        {s => <button onClick={() => catalog.setSort(s.id)}>{s.label}</button>}
      </For>
      <ul>
        <For each={catalog.items()}>
          {item => (
            <li>
              {item.title} · {formatPrice(item.price)}
            </li>
          )}
        </For>
      </ul>
      <button disabled={!catalog.pageInfo()?.next} onClick={() => catalog.next()}>
        Next page
      </button>
    </Loading>
  );
}

render(
  () => (
    <CommerceProvider adapter={makeMemoryAdapter()} market={{ country: "US", currencyCode: "USD" }}>
      <Listing />
    </CommerceProvider>
  ),
  document.getElementById("app")!,
);
```

```ts
// Type
function createCatalog(
  base: Accessor<Partial<CatalogQuery>>, // e.g. { collection: "shoes" }
  options?: {
    searchParams?: boolean | { keys?: Partial<CatalogParamKeys>; history?: "push" | "replace" };
    pageSize?: number;
    fetcher?: (query: CatalogQuery, ctx: OpContext) => Promise<CatalogPage>; // e.g. Algolia
  },
): {
  items: Accessor<ProductSummary[]>;
  facets: Accessor<Facet[]>;
  dimensions: Accessor<Dimension[] | undefined>; // engines without facets
  pageInfo: Accessor<PageInfo | undefined>; // next, prev, total, end
  query: Accessor<CatalogQuery>;
  sorts: Accessor<{ id: string; label: string }[]>; // valid for the current context
  toggleFilter(token: string): void;
  setSort(id: string | undefined): void;
  setPrice(range: { min?: string; max?: string } | undefined): void;
  setTerm(term: string | undefined): void;
  next(): boolean;
  prev(): boolean;
  goTo?(page: number): boolean; // offset engines only
  reset(): void;
};

// Example
const catalog = createCatalog(() => ({ collection: params.collection }), { searchParams: true });

<For each={catalog.facets()}>
  {facet => (
    <For each={facet.values}>
      {v => (
        <label>
          <input type="checkbox" checked={v.selected} onChange={() => catalog.toggleFilter(v.token)} />
          {v.label} ({v.count})
        </label>
      )}
    </For>
  )}
</For>;
```

With `searchParams: true`, the query lives in the URL (`?q=…&filter=…&sort=…&after=…`), so server and client derive the same page. The codec is also available on its own: `catalogQueryFromSearchParams` / `catalogQueryToSearchParams`.

## `createCatalogPages`

An infinite "load more" list. The first page renders on the server; later pages append.

```ts
// Type
function createCatalogPages(query: Accessor<CatalogQuery>, options?): {
  items: Store<ProductSummary[]>;
  facets: Accessor<Facet[]>;
  hasMore: Accessor<boolean>;
  loadMore(): Promise<boolean>;
  isLoadingMore: Accessor<boolean>;
  reset(): void;
};

// Example
const pages = createCatalogPages(() => ({ collection: "new-arrivals", first: 12 }));
<button disabled={!pages.hasMore() || pages.isLoadingMore()} onClick={() => pages.loadMore()}>
  Load more
</button>;
```

## `createPredictiveSearch`

Debounced search-as-you-type. It runs only in the browser and returns an empty result during SSR and hydration. On engines without predictive search, it falls back to a small catalog query.

```ts
// Type
function createPredictiveSearch(
  term: Accessor<string>,
  options?: { debounce?: number; minLength?: number }, // defaults 150 ms, 2
): Accessor<{ products: ProductSummary[]; queries: string[] }>;

// Example
const [term, setTerm] = createSignal("");
const results = createPredictiveSearch(term);
```

## `toMoney`

Converts an engine's money losslessly. Decimal strings keep their digits, minor units are shifted with `BigInt`, and currency codes are upper-cased. Adapters use it; you only need it when writing one.

```ts
// Type
function toMoney(
  input:
    | { decimal: string | number; currencyCode: string } // Shopify, Medusa
    | { minor: number | bigint; fractionDigits: number; currencyCode: string }, // cent amounts
): Money;
// Display-only helpers (no addition or multiplication, on purpose):
function compareMoney(a: Money, b: Money): -1 | 0 | 1;
function discountPercent(price?: Money, compareAt?: Money): number | undefined;
function priceDisplayFrom(variants: { price?: Money }[]): PriceDisplay | undefined;

// Example
toMoney({ minor: 1999, fractionDigits: 2, currencyCode: "usd" }); // { amount: "19.99", currencyCode: "USD" }
discountPercent(price, compareAt); // 17 (rounded down, never overstated)
```

## `formatMoney` / `createMoneyFormat`

Locale-aware formatting through a cached `Intl.NumberFormat`. The exact decimal string is passed to `Intl` (it never goes through a float), and non-ISO currencies fall back to `"19.00 USDC"`.

```tsx repl
import { render } from "@solidjs/web";
import { createSignal, For } from "solid-js";
import { formatMoney, toMoney } from "@solid-primitives/commerce";

// Engines send decimal strings or minor units; toMoney keeps every digit.
const prices = [
  toMoney({ decimal: "1999.5", currencyCode: "usd" }),
  toMoney({ minor: 1999, fractionDigits: 0, currencyCode: "JPY" }),
  toMoney({ minor: 12345, fractionDigits: 3, currencyCode: "KWD" }),
];

function Prices() {
  const [locale, setLocale] = createSignal("en-US");
  return (
    <>
      <For each={["en-US", "de-DE", "ja-JP"]}>
        {l => <button onClick={() => setLocale(l)}>{l}</button>}
      </For>
      <For each={prices}>{m => <p>{formatMoney(m, { locale: locale() })}</p>}</For>
    </>
  );
}

render(() => <Prices />, document.getElementById("app")!);
```

```ts
// Type
function formatMoney(m: Money | undefined, options?: MoneyFormatOptions): string;
function formatPrice(display: PriceDisplay | undefined, options?: PriceFormatOptions): string; // "from $10.00"
function createMoneyFormat(options?: MaybeAccessor<MoneyFormatOptions>): (m?: Money) => string;
interface MoneyFormatOptions {
  locale?: string; // createMoneyFormat defaults to the market's language
  currencyDisplay?: "symbol" | "narrowSymbol" | "code" | "name";
  trimZeros?: boolean; // "$20" instead of "$20.00"
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
}

// Example
const fmt = createMoneyFormat({ trimZeros: true });
<span>{fmt(selection.price())}</span>;
```

## `useMarket`

```tsx repl
import { render } from "@solidjs/web";
import { For, Loading } from "solid-js";
import {
  CommerceProvider,
  createMoneyFormat,
  useCart,
  useMarket,
} from "@solid-primitives/commerce";
import { makeMemoryAdapter } from "@solid-primitives/commerce/testing";

function Switcher() {
  const cart = useCart();
  const { markets, switchMarket } = useMarket();
  const fmt = createMoneyFormat();
  return (
    <Loading fallback={<p>Loading…</p>}>
      <button onClick={() => cart.add({ merchandiseId: "var_hoodie_s_grey", quantity: 1 })}>
        Add a hoodie
      </button>
      <p>
        <For each={markets()}>
          {m => <button onClick={() => switchMarket(m.market)}>{m.label}</button>}
        </For>
      </p>
      {/* The engine re-prices the cart in the new currency. */}
      <p>Total: {fmt(cart.totals()?.total)}</p>
    </Loading>
  );
}

render(
  () => (
    <CommerceProvider
      adapter={makeMemoryAdapter({ latency: 400 })}
      market={{ country: "US", currencyCode: "USD" }}
    >
      <Switcher />
    </CommerceProvider>
  ),
  document.getElementById("app")!,
);
```

```ts
// Type
function useMarket(): {
  market: Accessor<Market>;
  markets: Accessor<MarketOption[] | undefined>; // engines with capabilities.markets === "list"
  switchMarket(market: Market): Promise<CartMutationResult>;
};

// Example
const { market, markets, switchMarket } = useMarket();
<select onChange={e => switchMarket(markets()!.find(m => m.id === e.currentTarget.value)!.market)}>
  <For each={markets()}>{m => <option value={m.id}>{m.label}</option>}</For>
</select>;
```

`switchMarket` moves the cart to the new market first: it re-prices the cart in place, or, on engines that need a new cart per market, replays the lines and warns about anything that couldn't move. Then it commits the market, so prices and currency change together and the market never snaps back. The chosen market is persisted in a cookie, so SSR renders it.

## `createCustomer`

```ts
// Type
function createCustomer(): {
  customer: Accessor<Customer | null>;
  isLoggedIn: Accessor<boolean>;
  login(
    request:
      | { kind: "credentials"; email: string; password: string }
      | { kind: "redirect"; returnTo: string },
    options?: { navigate?: boolean },
  ): Promise<LoginStep>;
  completeLogin(params: URLSearchParams | string): Promise<LoginStep>; // OAuth callback
  register?(request: RegisterRequest): Promise<LoginStep>; // when the engine supports it
  logout(): Promise<void>;
};

// Example
const { customer, login, logout } = createCustomer();
await login({ kind: "credentials", email, password });
```

After a login or logout, the cart is attached to the customer (on engines that need it) and refreshed, and an anonymous wishlist is merged into the customer's. Tokens go to the `SessionStore` and are never returned to the page.

## `createWishlist`

```ts
// Type
function createWishlist(options?: {
  backend?: WishlistBackend | "auto" | "local" | "adapter"; // auto: engine list when logged in, else localStorage
  key?: string;
}): {
  items: Accessor<WishlistItem[]>;
  count: Accessor<number>;
  has(productId: ID, variantId?: ID): boolean;
  toggle(productId: ID, variantId?: ID): Promise<WishlistItem[]>;
  add(productId: ID, variantId?: ID): Promise<WishlistItem[]>;
  remove(productId: ID, variantId?: ID): Promise<WishlistItem[]>;
};

// Example
const wishlist = createWishlist();
<button aria-pressed={wishlist.has(product.id)} onClick={() => wishlist.toggle(product.id)}>♥</button>;
```

The local list renders empty on the server and during hydration, then loads, so the markup always matches.

## `makeCommerceHandler` / `makeRemoteAdapter`

Some calls must not run in the browser: private tokens, customer login, or engines whose credentials can't be public. Run the adapter on your server behind one server function, and give the browser a remote adapter with the same capabilities. The handler is deny-by-default. In server-managed mode, the cart credential stays in an httpOnly cookie and the browser only ever sees a placeholder ref.

```ts
// Type
function makeCommerceHandler(
  adapter: CommerceAdapter,
  options: {
    allow: readonly CommerceOp[] | "all-cart-and-read";
    session?: (request?: Request) => SessionStore;
    cartRef?: { get(session, market): CartRef | null; set(session, ref, market): void };
  },
): (op: CommerceOp, payload: unknown, request?: Request) => Promise<unknown>;
function makeRemoteAdapter<C extends Capabilities>(capabilities: C, transport: CommerceTransport, name?: string): CommerceAdapter<C>;

// Example (SolidStart)
// server.ts
const handler = makeCommerceHandler(shopifyAdapter({ storeDomain, privateToken: process.env.SHOPIFY_PRIVATE_TOKEN }), {
  allow: "all-cart-and-read",
  session: () => cookieSession(getRequestEvent()!),
  cartRef: {
    get: (s, m) => parseCartRef(s.get(`cart:${marketScope(m)}`)),
    set: (s, ref, m) => s.set(`cart:${marketScope(m)}`, ref ? JSON.stringify(ref) : undefined, { httpOnly: true }),
  },
});
export async function commerceRpc(op: CommerceOp, payload: unknown) {
  "use server";
  return handler(op, payload, getRequestEvent()?.request);
}

// client.ts
const adapter = makeRemoteAdapter(shopifyCapabilities, commerceRpc, "shopify");
<CommerceProvider adapter={adapter} market={US} cartRefStorage={serverManagedCartRef()} />;
```

## Writing an adapter

An adapter is a set of plain async functions over the normalized types, declared with `defineAdapter`. It throws if the capabilities you declare don't match the operations you implement. `runAdapterConformance` then checks the adapter against the contract with any test runner. It covers money shapes, cart round trips, secrets never leaking into `Cart`, discount behavior, pagination, and the checkout handoff.

```ts
// Type
function defineAdapter<C extends Capabilities>(
  name: string,
  capabilities: C,
  impl: { cart; product; catalog; markets?; customer?; wishlist? },
): CommerceAdapter<C>;
function runAdapterConformance(
  name: string,
  make: () => CommerceAdapter | Promise<CommerceAdapter>,
  fixtures: ConformanceFixtures,
  t: { describe; it; expect },
): void;

// Example
export const myEngine = (o: { baseUrl: string }) =>
  defineAdapter("my-engine", capabilities, {
    cart: { get, create, addLines, updateLines, removeLines, setDiscountCodes, checkout },
    product: { get: async ({ slug }, ctx) => mapProduct(await api(`/products/${slug}`, ctx)) },
    catalog: { query: async (q, ctx) => mapPage(await api(`/products?${toParams(q)}`, ctx)) },
  });

// my-engine.test.ts
runAdapterConformance("my-engine", () => myEngine({ baseUrl, fetch: replay }), fixtures, {
  describe,
  it,
  expect,
});
```

Rules of thumb: convert money with `toMoney`; return `null` for "not found" instead of throwing; report non-fatal notices as `CartWarning`s; keep credentials inside `CartRef.data`; and leave out any field the engine doesn't supply.

## SSR and hydration

- The cart renders on the server when its ref is readable from the request (the default cookie storage). Otherwise the server renders an empty cart and the browser loads it after hydration, without flipping the served markup to a loading state.
- Product and catalog memos render on the server and hydrate from the served values.
- Predictive search and the local wishlist are browser-only. They render empty on both sides, then load.
- Cart actions, `checkout()` and `switchMarket()` reject on the server.

## Changelog

See [CHANGELOG.md](./CHANGELOG.md).
