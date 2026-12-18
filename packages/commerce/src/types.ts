/**
 * Normalized commerce domain.
 *
 * Rule: a field an engine cannot supply is optional or `undefined`, never faked.
 * Engine credentials (cart keys, versions, session tokens) never appear on these
 * types; they live in the opaque {@link CartRef} or a server `SessionStore`.
 */

/** Opaque engine id. */
export type ID = string & {};

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

/** An exact decimal amount in major units, e.g. `{ amount: "19.99", currencyCode: "USD" }`. */
export interface Money {
  /** Exact decimal string in major units. Never a float. */
  amount: string;
  /** Upper-cased currency code. Usually ISO 4217, but may be non-ISO (e.g. `USDC`). */
  currencyCode: string;
}

/** Raw engine money, converted losslessly by `toMoney`. */
export type MoneyInput =
  | {
      /** Major-unit decimal: Shopify strings, Medusa/BigCommerce numbers. */
      decimal: string | number;
      currencyCode: string;
    }
  | {
      /** Minor units: commercetools `centAmount`, Saleor `fractionalAmount`, Vendure integers. */
      minor: number | bigint;
      fractionDigits: number;
      currencyCode: string;
    };

export type PriceDisplay =
  | { kind: "single"; price: Money; compareAt?: Money }
  | { kind: "range"; min: Money; max: Money; compareAtMin?: Money; compareAtMax?: Money };

// ---------------------------------------------------------------------------
// Market
// ---------------------------------------------------------------------------

/** Where and how the shopper is buying. Every field is optional; adapters read what they understand. */
export interface Market {
  /** ISO 3166-1 alpha-2 country. */
  country?: string;
  /** BCP 47 language tag. */
  language?: string;
  currencyCode?: string;
  /** Engine partition: Saleor channel, Vendure channel token, Medusa region id. */
  channel?: string;
}

export interface MarketOption {
  id: ID;
  label: string;
  market: Market;
  currency: { code: string; symbol?: string };
  languages?: string[];
}

// ---------------------------------------------------------------------------
// Extensibility
// ---------------------------------------------------------------------------

/** Engine payload types for the opt-in `raw` field. Adapters parameterize this. */
export interface CommerceRaw {
  product?: unknown;
  variant?: unknown;
  listItem?: unknown;
  cart?: unknown;
  line?: unknown;
  customer?: unknown;
}

/** Opt-in raw engine payload (adapter `includeRaw` option). Not serialized unless opted in. */
export type WithRaw<R extends CommerceRaw, K extends keyof CommerceRaw> = { raw?: R[K] };

/**
 * Declaration-merge this interface to type the `ext` field adapters fill
 * from extra GraphQL fragments or REST fields.
 *
 * ```ts
 * declare module "@solid-primitives/commerce" {
 *   interface CommerceExtensions { product: { vendor?: string } }
 * }
 * ```
 */
export interface CommerceExtensions {
  product: {};
  variant: {};
  cart: {};
  line: {};
}

// ---------------------------------------------------------------------------
// Product
// ---------------------------------------------------------------------------

export interface Image {
  url: string;
  alt?: string;
  width?: number;
  height?: number;
}

export interface Availability {
  forSale: boolean;
  backorder?: boolean;
  /** `null` = the engine hides stock levels. */
  quantity?: number | null;
  level?: "in" | "low" | "out";
}

export interface OptionValue {
  id: ID;
  label: string;
  swatch?: { color?: string; image?: Image };
  /** Shopify combined listings: the value lives on another product. */
  linkedProductHandle?: string;
}

export interface ProductOption {
  id: ID;
  /** Exact-case option name, used as the {@link Selection} key. */
  name: string;
  values: OptionValue[];
}

/** Option name → value label, exact case. */
export type Selection = Record<string, string>;

/** Engine product modifiers that are not variant axes (BigCommerce modifiers). */
export interface Customization {
  id: ID;
  name: string;
  required: boolean;
  kind: "choice" | "checkbox" | "text" | "number" | "date" | "file";
  values?: OptionValue[];
}

export type CustomizationValue =
  string | number | boolean | { date: string } | { fileId: string } | { valueIds: ID[] };

export interface QuantityRule {
  min?: number;
  max?: number;
  increment?: number;
}

export interface Variant<R extends CommerceRaw = CommerceRaw> extends WithRaw<R, "variant"> {
  id: ID;
  sku?: string;
  title: string;
  selection: Selection;
  /** Optional: some engines return no price without a price context. */
  price?: Money;
  compareAt?: Money;
  unitPrice?: Money;
  availability: Availability;
  image?: Image;
  quantityRule?: QuantityRule;
  ext?: CommerceExtensions["variant"];
}

export interface ProductSummary<R extends CommerceRaw = CommerceRaw> extends WithRaw<
  R,
  "listItem"
> {
  id: ID;
  /** Shopify handle, Medusa handle, BigCommerce path, commercetools localized slug. */
  slug?: string;
  title: string;
  image?: Image;
  price?: PriceDisplay;
  availableForSale?: boolean;
}

/** Engine-provided existence/availability oracle for option combinations (Shopify encoded variants). */
export interface VariantMatrix {
  exists(selection: Selection): boolean;
  available(selection: Selection): boolean;
}

export interface Product<R extends CommerceRaw = CommerceRaw>
  extends Omit<ProductSummary<R>, "raw">, WithRaw<R, "product"> {
  description?: { format: "html" | "text" | "editorjs" | "markdown"; value: string };
  images: Image[];
  options: ProductOption[];
  customizations?: Customization[];
  variants: Variant<R>[];
  /** `false` when the engine truncated the variant list (e.g. Shopify's first-N). */
  variantsComplete: boolean;
  matrix?: VariantMatrix;
  ext?: CommerceExtensions["product"];
}

export type ProductLookup = { slug: string } | { id: ID };

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

/** Opaque pagination cursor. Offset engines encode `o:<offset>`. */
export type Cursor = string & {};

export interface PageInfo {
  next?: Cursor;
  prev?: Cursor;
  total?: number;
  /** `true` when `total` is a lower bound (engine caps counting). */
  totalCapped?: boolean;
  /** 1-based page number, offset engines only. */
  page?: number;
  end?: "exhausted" | "engine-cap";
}

export interface FacetValue {
  /** Opaque, re-submittable filter token. */
  token: string;
  label: string;
  count?: number;
  selected: boolean;
  swatch?: OptionValue["swatch"];
}

export interface Facet {
  id: ID;
  label: string;
  type: "list" | "range" | "boolean";
  multi: boolean;
  values: FacetValue[];
  range?: { min: string; max: string };
}

/** Adapter-emitted filter tokens for engines without dynamic facets. */
export interface Dimension {
  id: ID;
  label: string;
  values: { token: string; label: string }[];
}

export interface CatalogQuery {
  /** Collection / category handle or id. */
  collection?: string;
  term?: string;
  /** Opaque filter tokens from {@link Facet} or {@link Dimension} values. */
  filters?: string[];
  price?: { min?: string; max?: string };
  /** One of the adapter's `capabilities.catalog.sorts` ids. */
  sort?: string;
  first?: number;
  cursor?: Cursor;
}

export interface CatalogPage<R extends CommerceRaw = CommerceRaw> {
  items: ProductSummary<R>[];
  facets: Facet[];
  pageInfo: PageInfo;
}

export interface PredictiveResult<R extends CommerceRaw = CommerceRaw> {
  products: ProductSummary<R>[];
  queries: string[];
}

// ---------------------------------------------------------------------------
// Cart
// ---------------------------------------------------------------------------

export interface LineCost {
  unit?: Money;
  compareAtUnit?: Money;
  subtotal?: Money;
  total?: Money;
}

export interface CartLine<R extends CommerceRaw = CommerceRaw> extends WithRaw<R, "line"> {
  /** `optimistic:<n>` until the server confirms the line. */
  id: ID;
  merchandiseId: ID;
  productId?: ID;
  title: string;
  variantTitle?: string;
  image?: Image;
  quantity: number;
  selection?: Selection;
  attributes?: Record<string, string>;
  customizations?: Record<ID, CustomizationValue>;
  /** Server-computed only. Dropped from lines touched by an optimistic projection. */
  cost?: LineCost;
  quantityRule?: QuantityRule;
  editable?: { quantity: boolean; remove: boolean };
  parentLineId?: ID;
  components?: CartLine<R>[];
  ext?: CommerceExtensions["line"];
}

export interface CartTotals {
  /** Lines only (Shopify `subtotalAmount`, Medusa `item_subtotal`). */
  merchandiseSubtotal?: Money;
  /** Only when the engine reports it. Absent on Shopify. */
  discount?: Money;
  shipping?: Money;
  tax?: Money;
  duty?: Money;
  total?: Money;
  /** Totals are estimates until checkout (taxes/shipping unknown). */
  estimated: boolean;
  taxIncluded?: boolean;
}

export interface DiscountCode {
  code: string;
  applicable: boolean;
  reason?: string;
}

export interface GiftCard {
  id: ID;
  lastChars?: string;
  applied?: Money;
  balance?: Money;
}

export interface Cart<R extends CommerceRaw = CommerceRaw> extends WithRaw<R, "cart"> {
  /** Safe to render or log. NOT the credential. */
  publicId: ID;
  lines: CartLine<R>[];
  totalQuantity: number;
  totals: CartTotals;
  currencyCode: string;
  discountCodes: DiscountCode[];
  giftCards?: GiftCard[];
  buyer?: { email?: string; country?: string; loggedIn: boolean };
  note?: string;
  ext?: CommerceExtensions["cart"];
}

/** Opaque, SECRET cart handle. Never put it in memo values or hydration data. */
export interface CartRef {
  adapter: string;
  v: 1;
  data: string;
}

export interface CartWarning {
  code:
    | "quantity-adjusted"
    | "out-of-stock"
    | "unavailable-in-market"
    | "discount-not-applicable"
    | "discount-replaced"
    | "discounts-dropped"
    | "gift-cards-dropped"
    | "currency-fallback"
    | "line-not-replayed"
    | "partial"
    | (string & {});
  message: string;
  lineId?: ID;
  discountCode?: string;
  requested?: number;
  actual?: number;
}

export interface CartResult<R extends CommerceRaw = CommerceRaw> {
  /** `null` = the cart is gone (expired, completed, or never existed). */
  cart: Cart<R> | null;
  ref: CartRef | null;
  warnings: CartWarning[];
}

export interface LineInput {
  merchandiseId: ID;
  quantity: number;
  attributes?: Record<string, string>;
  customizations?: Record<ID, CustomizationValue>;
  sellingPlanId?: ID;
  parentLineId?: ID;
}

export interface LineUpdate {
  id: ID;
  quantity: number;
  attributes?: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Checkout
// ---------------------------------------------------------------------------

export type CheckoutHandoff =
  /** Hosted checkout (Shopify, BigCommerce). `singleUse` URLs must be fetched at click time. */
  | { kind: "redirect"; url: string; singleUse?: boolean }
  | { kind: "embedded"; url: string }
  /** commercetools Checkout session; the app loads the CT Checkout SDK. */
  | { kind: "session"; sessionId: string; region: string; projectKey: string }
  /** No hosted checkout (Medusa, Saleor, Vendure): the app owns the checkout route. */
  | { kind: "app"; path?: string };

// ---------------------------------------------------------------------------
// Customer / wishlist
// ---------------------------------------------------------------------------

export type LoginRequest =
  { kind: "credentials"; email: string; password: string } | { kind: "redirect"; returnTo: string };

export interface RegisterRequest {
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
}

/** Tokens are never returned to the client; they go to the `SessionStore`. */
export type LoginStep =
  | { kind: "done"; customer: Customer }
  | { kind: "redirect"; url: string }
  | { kind: "verification-required"; message?: string };

export interface Customer<R extends CommerceRaw = CommerceRaw> extends WithRaw<R, "customer"> {
  id: ID;
  email?: string;
  firstName?: string;
  lastName?: string;
}

export interface WishlistItem {
  productId: ID;
  variantId?: ID;
  /** Epoch milliseconds. */
  addedAt: number;
}
