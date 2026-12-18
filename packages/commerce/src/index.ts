/**
 * `@solid-primitives/commerce`: engine-agnostic storefront primitives.
 *
 * This entry holds the normalized types, the adapter contract and the reactive
 * primitives. It contains no engine code: adapters live in the `./shopify`,
 * `./medusa` and `./testing` subpath exports.
 */

// Normalized domain types
export type {
  ID,
  Money,
  MoneyInput,
  PriceDisplay,
  Market,
  MarketOption,
  CommerceRaw,
  WithRaw,
  CommerceExtensions,
  Image,
  Availability,
  OptionValue,
  ProductOption,
  Selection,
  Customization,
  CustomizationValue,
  QuantityRule,
  Variant,
  ProductSummary,
  VariantMatrix,
  Product,
  ProductLookup,
  Cursor,
  PageInfo,
  FacetValue,
  Facet,
  Dimension,
  CatalogQuery,
  CatalogPage,
  PredictiveResult,
  LineCost,
  CartLine,
  CartTotals,
  DiscountCode,
  GiftCard,
  Cart,
  CartRef,
  CartWarning,
  CartResult,
  LineInput,
  LineUpdate,
  CheckoutHandoff,
  LoginRequest,
  RegisterRequest,
  LoginStep,
  Customer,
  WishlistItem,
} from "./types.ts";

// Errors
export {
  CommerceError,
  isCommerceError,
  type CommerceErrorCode,
  type CommerceErrorInit,
} from "./errors.ts";

// Adapter contract
export {
  defineAdapter,
  checkCapabilities,
  COMMERCE_OPS,
  READ_OPS,
  type Capabilities,
  type OpContext,
  type CartOps,
  type ProductOps,
  type CatalogOps,
  type MarketOps,
  type CustomerOps,
  type WishlistBackend,
  type CommerceAdapter,
  type SessionStore,
  type CommerceOp,
} from "./adapter.ts";

// Money
export {
  toMoney,
  moneyToMinor,
  compareMoney,
  isZeroMoney,
  discountPercent,
  minMoney,
  maxMoney,
  priceDisplayFrom,
  currencyFractionDigits,
} from "./money.ts";
export {
  makeMoneyFormatter,
  formatMoney,
  formatPrice,
  type MoneyFormatOptions,
  type PriceFormatOptions,
} from "./format.ts";
export { createMoneyFormat } from "./format-reactive.ts";

// Product & variants
export {
  isSelectionComplete,
  resolveVariant,
  buildOptionMatrix,
  defaultSelection,
  selectionFromParams,
  selectionToParams,
  type OptionValueState,
  type OptionState,
  type ResolveVariantOptions,
} from "./product/variants.ts";
export {
  decodeEncodedVariant,
  isOptionValueCombinationInEncodedVariant,
  makeEncodedVariantMatrix,
} from "./product/encoded-variant.ts";
export {
  createProduct,
  createVariantSelection,
  type CommerceSourceOptions,
  type CreateProductOptions,
  type CreateVariantSelectionOptions,
  type VariantSelection,
} from "./product/create.ts";

// Catalog & search
export {
  DEFAULT_CATALOG_PARAM_KEYS,
  normalizeCatalogQuery,
  catalogQueryFromSearchParams,
  catalogQueryToSearchParams,
  catalogQueryKey,
  toggleFilterToken,
  withSort,
  withTerm,
  withPrice,
  withCursor,
  encodeOffsetCursor,
  decodeOffsetCursor,
  type CatalogParamKeys,
  type CatalogParamsOptions,
} from "./catalog/params.ts";
export {
  createCatalog,
  createCatalogPages,
  createPredictiveSearch,
  type CatalogFetcher,
  type CreateCatalogOptions,
  type CatalogApi,
  type CreateCatalogPagesOptions,
  type CatalogPagesApi,
  type CreatePredictiveSearchOptions,
} from "./catalog/create.ts";

// Cart
export {
  marketScope,
  scopeHash,
  parseCartRef,
  cookieCartRefStorage,
  localCartRefStorage,
  memoryCartRefStorage,
  serverManagedCartRef,
  SERVER_MANAGED_REF,
  type CartRefStorage,
  type CookieCartRefStorageOptions,
  type LocalCartRefStorageOptions,
} from "./cart/storage.ts";
export {
  projectLines,
  makeOptimisticId,
  isOptimisticId,
  sameRecord,
  sameLineKey,
  type PendingLineOp,
} from "./cart/project.ts";
export { mergeWarnings, reconcileWarnings, type ReconcileRequest } from "./cart/reconcile.ts";
export {
  makeCartSession,
  type CartSessionOptions,
  type CartMutationResult,
  type CartSession,
} from "./cart/session.ts";
export {
  createCart,
  type CreateCartOptions,
  type CheckoutOptions,
  type CartApi,
} from "./cart/create.ts";

// Commerce instance, market, customer, wishlist
export {
  createCommerce,
  CommerceProvider,
  useCommerce,
  useCart,
  useMarket,
  type CreateCommerceOptions,
  type Commerce,
  type CommerceProviderProps,
} from "./context.ts";
export {
  createMarket,
  DEFAULT_MARKET_COOKIE,
  type CreateMarketOptions,
  type MarketApi,
} from "./market.ts";
export {
  createCustomer,
  useCustomer,
  type CreateCustomerOptions,
  type LoginOptions,
  type CustomerApi,
  type SessionChange,
} from "./customer.ts";
export {
  createWishlist,
  useWishlist,
  makeLocalWishlistBackend,
  type WishlistStorage,
  type LocalWishlistBackendOptions,
  type LocalWishlistBackend,
  type CreateWishlistOptions,
  type WishlistApi,
} from "./wishlist.ts";

// Transport (BFF)
export {
  makeCommerceHandler,
  makeRemoteAdapter,
  serverCartRef,
  SERVER_CART_REF_DATA,
  type CommerceTransport,
  type CommerceHandler,
  type SerializedCommerceError,
  type CommerceHandlerOptions,
} from "./transport.ts";
