/**
 * Shopify Storefront API payload → normalized domain. Pure functions, no I/O.
 *
 * Secret handling: the cart gid carries `?key=<secret>`. Only {@link cartRefFrom}
 * keeps it; everything that reaches a `Cart` goes through {@link publicCartId}.
 * Cart warnings' `target` can be the keyed cart gid, so it is only used when it
 * is a `CartLine` gid.
 */
import { CommerceError } from "../../errors.ts";
import { compareMoney, isZeroMoney, toMoney } from "../../money.ts";
import { makeEncodedVariantMatrix } from "../../product/encoded-variant.ts";
import type {
  Cart,
  CartLine,
  CartRef,
  CartWarning,
  CommerceRaw,
  Facet,
  FacetValue,
  Image,
  Money,
  OptionValue,
  PriceDisplay,
  Product,
  ProductOption,
  ProductSummary,
  QuantityRule,
  Selection,
  Variant,
} from "../../types.ts";

export const SHOPIFY_ADAPTER_NAME = "shopify";

/** Raw Storefront API nodes, exposed on `raw` when `includeRaw` is set. */
export interface ShopifyRaw extends CommerceRaw {
  product?: Record<string, unknown>;
  variant?: Record<string, unknown>;
  listItem?: Record<string, unknown>;
  /** The cart node with `id` replaced by the public (key-less) id. */
  cart?: Record<string, unknown>;
  line?: Record<string, unknown>;
}

export interface MapOptions {
  includeRaw?: boolean;
}

// ---------------------------------------------------------------------------
// Payload shapes (only the fields our documents select)
// ---------------------------------------------------------------------------

export interface SMoney {
  amount: string;
  currencyCode: string;
}
export interface SImage {
  url: string;
  altText?: string | null;
  width?: number | null;
  height?: number | null;
}
interface SSwatch {
  color?: string | null;
  image?: { previewImage?: SImage | null } | null;
}
export interface SProductCard {
  id: string;
  handle: string;
  title: string;
  availableForSale: boolean;
  featuredImage?: SImage | null;
  priceRange?: { minVariantPrice: SMoney; maxVariantPrice: SMoney };
  compareAtPriceRange?: { minVariantPrice: SMoney; maxVariantPrice: SMoney };
}
export interface SVariant {
  id: string;
  sku?: string | null;
  title: string;
  availableForSale: boolean;
  currentlyNotInStock?: boolean;
  quantityAvailable?: number | null;
  selectedOptions: { name: string; value: string }[];
  price: SMoney;
  compareAtPrice?: SMoney | null;
  unitPrice?: SMoney | null;
  image?: SImage | null;
  quantityRule?: SQuantityRule | null;
}
interface SQuantityRule {
  minimum: number;
  maximum?: number | null;
  increment: number;
}
export interface SProduct extends SProductCard {
  descriptionHtml?: string;
  images?: { nodes: SImage[] };
  options: {
    id: string;
    name: string;
    optionValues: {
      id: string;
      name: string;
      swatch?: SSwatch | null;
      firstSelectableVariant?: { product: { handle: string } } | null;
    }[];
  }[];
  encodedVariantExistence?: string | null;
  encodedVariantAvailability?: string | null;
  variants: { nodes: SVariant[]; pageInfo: { hasNextPage: boolean } };
}
export interface SFilter {
  id: string;
  label: string;
  type: "LIST" | "BOOLEAN" | "PRICE_RANGE" | (string & {});
  values: {
    id: string;
    label: string;
    count: number;
    /** JSON-encoded `ProductFilter` (Shopify serializes the JSON scalar as a string). */
    input: string | Record<string, unknown>;
    swatch?: SSwatch | null;
  }[];
}
interface SLineBase {
  id: string;
  quantity: number;
  attributes: { key: string; value: string | null }[];
  cost: {
    amountPerQuantity: SMoney;
    compareAtAmountPerQuantity?: SMoney | null;
    subtotalAmount: SMoney;
    totalAmount: SMoney;
  };
  merchandise: {
    id?: string;
    title?: string;
    selectedOptions?: { name: string; value: string }[];
    image?: SImage | null;
    quantityRule?: SQuantityRule | null;
    product?: { id: string; handle: string; title: string };
  };
}
export interface SLine extends SLineBase {
  __typename?: string;
  parentRelationship?: { parent: { id: string } } | null;
  lineComponents?: SLineBase[];
}
export interface SCart {
  id: string;
  totalQuantity: number;
  note?: string | null;
  discountCodes: { code: string; applicable: boolean }[];
  appliedGiftCards: { id: string; lastCharacters: string; amountUsed: SMoney; balance: SMoney }[];
  buyerIdentity?: {
    countryCode?: string | null;
    email?: string | null;
    customer?: { id: string } | null;
  } | null;
  cost: {
    subtotalAmount: SMoney;
    subtotalAmountEstimated: boolean;
    totalAmount: SMoney;
    totalAmountEstimated: boolean;
    taxesIncluded?: boolean;
  };
  lines: { pageInfo?: { hasNextPage: boolean }; nodes: SLine[] };
}
export interface SUserError {
  code?: string | null;
  field?: string[] | null;
  message: string;
}
export interface SWarning {
  code: string;
  message: string;
  target: string;
}
export interface SCartPayload {
  cart: SCart | null;
  userErrors: SUserError[];
  warnings: SWarning[];
}

// ---------------------------------------------------------------------------
// Scalars
// ---------------------------------------------------------------------------

export const money = (m: SMoney): Money =>
  toMoney({ decimal: m.amount, currencyCode: m.currencyCode });
const moneyOpt = (m: SMoney | null | undefined): Money | undefined => (m ? money(m) : undefined);

export function image(i: SImage | null | undefined): Image | undefined {
  if (!i?.url) return undefined;
  const out: Image = { url: i.url };
  if (i.altText) out.alt = i.altText;
  if (i.width != null) out.width = i.width;
  if (i.height != null) out.height = i.height;
  return out;
}

const swatch = (s: SSwatch | null | undefined): OptionValue["swatch"] => {
  if (!s) return undefined;
  const img = image(s.image?.previewImage);
  if (!s.color && !img) return undefined;
  return { ...(s.color ? { color: s.color } : {}), ...(img ? { image: img } : {}) };
};

const quantityRule = (q: SQuantityRule | null | undefined): QuantityRule | undefined => {
  if (!q) return undefined;
  const out: QuantityRule = {};
  if (q.minimum > 1) out.min = q.minimum;
  if (q.maximum != null) out.max = q.maximum;
  if (q.increment > 1) out.increment = q.increment;
  return Object.keys(out).length ? out : undefined;
};

/** Shopify's placeholder option for single-variant products. */
const DEFAULT_TITLE_NAME = "Title";
const DEFAULT_TITLE = "Default Title";

const isDefaultTitleOption = (name: string, value: string): boolean =>
  name === DEFAULT_TITLE_NAME && value === DEFAULT_TITLE;

/** Selected options as a {@link Selection}, minus Shopify's `Title: Default Title` placeholder. */
const selection = (opts: { name: string; value: string }[] | undefined): Selection =>
  Object.fromEntries(
    (opts ?? []).filter(o => !isDefaultTitleOption(o.name, o.value)).map(o => [o.name, o.value]),
  );

const usefulCompareAt = (c: Money | undefined, against: Money): Money | undefined =>
  c && !isZeroMoney(c) && c.currencyCode === against.currencyCode && compareMoney(c, against) > 0
    ? c
    : undefined;

// ---------------------------------------------------------------------------
// Product
// ---------------------------------------------------------------------------

export function priceDisplay(p: SProductCard): PriceDisplay | undefined {
  if (!p.priceRange) return undefined;
  const min = money(p.priceRange.minVariantPrice);
  const max = money(p.priceRange.maxVariantPrice);
  // Shopify reports 0.0 when no variant has a compare-at price.
  const cmpMin = moneyOpt(p.compareAtPriceRange?.minVariantPrice);
  const cmpMax = moneyOpt(p.compareAtPriceRange?.maxVariantPrice);
  if (compareMoney(min, max) === 0) {
    const compareAt = usefulCompareAt(cmpMax, min);
    return compareAt ? { kind: "single", price: min, compareAt } : { kind: "single", price: min };
  }
  const out: PriceDisplay = { kind: "range", min, max };
  const validMin = usefulCompareAt(cmpMin, min);
  const validMax = usefulCompareAt(cmpMax, max);
  if (validMin) out.compareAtMin = validMin;
  if (validMax) out.compareAtMax = validMax;
  return out;
}

export function productSummary(p: SProductCard, o: MapOptions = {}): ProductSummary<ShopifyRaw> {
  const out: ProductSummary<ShopifyRaw> = {
    id: p.id,
    slug: p.handle,
    title: p.title,
    availableForSale: p.availableForSale,
  };
  const img = image(p.featuredImage);
  if (img) out.image = img;
  const price = priceDisplay(p);
  if (price) out.price = price;
  if (o.includeRaw) out.raw = p as unknown as Record<string, unknown>;
  return out;
}

export function variant(v: SVariant, o: MapOptions = {}): Variant<ShopifyRaw> {
  const out: Variant<ShopifyRaw> = {
    id: v.id,
    title: v.title === DEFAULT_TITLE ? "" : v.title,
    selection: selection(v.selectedOptions),
    price: money(v.price),
    availability: {
      forSale: v.availableForSale,
      // Sellable while out of stock = the merchant allows overselling.
      ...(v.currentlyNotInStock !== undefined
        ? { backorder: v.availableForSale && v.currentlyNotInStock }
        : {}),
      ...(v.quantityAvailable !== undefined ? { quantity: v.quantityAvailable } : {}),
    },
  };
  if (v.sku) out.sku = v.sku;
  const cmp = usefulCompareAt(moneyOpt(v.compareAtPrice), out.price!);
  if (cmp) out.compareAt = cmp;
  const unit = moneyOpt(v.unitPrice);
  if (unit) out.unitPrice = unit;
  const img = image(v.image);
  if (img) out.image = img;
  const rule = quantityRule(v.quantityRule);
  if (rule) out.quantityRule = rule;
  if (o.includeRaw) out.raw = v as unknown as Record<string, unknown>;
  return out;
}

export function product(p: SProduct, o: MapOptions = {}): Product<ShopifyRaw> {
  const options: ProductOption[] = p.options.map(opt => ({
    id: opt.id,
    name: opt.name,
    values: opt.optionValues.map(v => {
      const value: OptionValue = { id: v.id, label: v.name };
      const s = swatch(v.swatch);
      if (s) value.swatch = s;
      const linked = v.firstSelectableVariant?.product.handle;
      if (linked && linked !== p.handle) value.linkedProductHandle = linked;
      return value;
    }),
  }));
  const { raw: _raw, ...summary } = productSummary(p);
  const out: Product<ShopifyRaw> = {
    ...summary,
    images: (p.images?.nodes ?? []).map(image).filter((i): i is Image => !!i),
    // A product without real options still reports a single "Title: Default Title" option.
    options: options.filter(
      opt => !(opt.values.length === 1 && isDefaultTitleOption(opt.name, opt.values[0]!.label)),
    ),
    variants: p.variants.nodes.map(v => variant(v, o)),
    variantsComplete: !p.variants.pageInfo.hasNextPage,
  };
  if (p.descriptionHtml) out.description = { format: "html", value: p.descriptionHtml };
  // The encoding indexes into the full, unfiltered option list.
  if (p.encodedVariantExistence != null && p.encodedVariantAvailability != null)
    out.matrix = makeEncodedVariantMatrix(
      options,
      p.encodedVariantExistence,
      p.encodedVariantAvailability,
    );
  if (o.includeRaw) out.raw = p as unknown as Record<string, unknown>;
  return out;
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

/** Canonical form of a filter token so `{"a":1}` and `{ "a": 1 }` compare equal. */
export function canonicalFilterToken(token: string): string {
  try {
    return JSON.stringify(JSON.parse(token));
  } catch {
    return token;
  }
}

const filterInput = (input: string | Record<string, unknown>): string =>
  typeof input === "string" ? input : JSON.stringify(input);

export function facets(filters: SFilter[] | undefined, selected: readonly string[] = []): Facet[] {
  const chosen = new Set(selected.map(canonicalFilterToken));
  return (filters ?? []).map(f => {
    const type: Facet["type"] =
      f.type === "PRICE_RANGE" ? "range" : f.type === "BOOLEAN" ? "boolean" : "list";
    const values: FacetValue[] = f.values.map(v => {
      const token = filterInput(v.input);
      const value: FacetValue = {
        token,
        label: v.label,
        count: v.count,
        selected: chosen.has(canonicalFilterToken(token)),
      };
      const s = swatch(v.swatch);
      if (s) value.swatch = s;
      return value;
    });
    const facet: Facet = { id: f.id, label: f.label, type, multi: type === "list", values };
    if (type === "range") {
      const range = priceRange(f.values[0] && filterInput(f.values[0].input));
      if (range) facet.range = range;
    }
    return facet;
  });
}

/** `{"price":{"min":0,"max":120.5}}` → `{ min: "0", max: "120.5" }` (no arithmetic). */
function priceRange(token: string | undefined): Facet["range"] {
  if (!token) return undefined;
  try {
    const p = JSON.parse(token)?.price;
    if (p && typeof p.min === "number" && typeof p.max === "number")
      return { min: String(p.min), max: String(p.max) };
  } catch {}
  return undefined;
}

// ---------------------------------------------------------------------------
// Cart
// ---------------------------------------------------------------------------

/** The cart gid without its `?key=` secret. Safe to render or log. */
export const publicCartId = (gid: string): string => {
  const q = gid.indexOf("?");
  return q === -1 ? gid : gid.slice(0, q);
};

export const cartRefFrom = (gid: string): CartRef => ({
  adapter: SHOPIFY_ADAPTER_NAME,
  v: 1,
  data: gid,
});

function attributes(
  list: { key: string; value: string | null }[],
): Record<string, string> | undefined {
  if (!list?.length) return undefined;
  return Object.fromEntries(list.map(a => [a.key, a.value ?? ""]));
}

function line(l: SLine | SLineBase, o: MapOptions, parentLineId?: string): CartLine<ShopifyRaw> {
  const m = l.merchandise;
  const out: CartLine<ShopifyRaw> = {
    id: l.id,
    merchandiseId: m.id ?? "",
    title: m.product?.title ?? m.title ?? "",
    quantity: l.quantity,
    cost: {
      unit: money(l.cost.amountPerQuantity),
      subtotal: money(l.cost.subtotalAmount),
      total: money(l.cost.totalAmount),
    },
  };
  const cmp = out.cost?.unit
    ? usefulCompareAt(moneyOpt(l.cost.compareAtAmountPerQuantity), out.cost.unit)
    : undefined;
  if (cmp) out.cost!.compareAtUnit = cmp;
  if (m.product?.id) out.productId = m.product.id;
  if (m.title && m.title !== DEFAULT_TITLE) out.variantTitle = m.title;
  const img = image(m.image);
  if (img) out.image = img;
  if (m.selectedOptions) {
    const sel = selection(m.selectedOptions);
    if (Object.keys(sel).length) out.selection = sel;
  }
  const attrs = attributes(l.attributes);
  if (attrs) out.attributes = attrs;
  const rule = quantityRule(m.quantityRule);
  if (rule) out.quantityRule = rule;
  const parent = parentLineId ?? (l as SLine).parentRelationship?.parent.id;
  if (parent) out.parentLineId = parent;
  const comps = (l as SLine).lineComponents;
  if (comps?.length) out.components = comps.map(c => line(c, o, l.id));
  if (o.includeRaw) out.raw = l as unknown as Record<string, unknown>;
  return out;
}

export function cart(c: SCart, o: MapOptions = {}): Cart<ShopifyRaw> {
  const subtotal = money(c.cost.subtotalAmount);
  const total = money(c.cost.totalAmount);
  const out: Cart<ShopifyRaw> = {
    publicId: publicCartId(c.id),
    lines: c.lines.nodes.map(l => line(l, o)),
    totalQuantity: c.totalQuantity,
    currencyCode: total.currencyCode,
    totals: {
      merchandiseSubtotal: subtotal,
      total,
      estimated: c.cost.subtotalAmountEstimated || c.cost.totalAmountEstimated,
      ...(c.cost.taxesIncluded !== undefined ? { taxIncluded: c.cost.taxesIncluded } : {}),
    },
    discountCodes: c.discountCodes.map(d => ({ code: d.code, applicable: d.applicable })),
    giftCards: c.appliedGiftCards.map(g => ({
      id: g.id,
      lastChars: g.lastCharacters,
      applied: money(g.amountUsed),
      balance: money(g.balance),
    })),
  };
  const b = c.buyerIdentity;
  if (b) {
    out.buyer = { loggedIn: !!b.customer };
    if (b.email) out.buyer.email = b.email;
    if (b.countryCode) out.buyer.country = b.countryCode;
  }
  if (c.note) out.note = c.note;
  if (o.includeRaw) out.raw = { ...(c as unknown as Record<string, unknown>), id: out.publicId };
  return out;
}

// ---------------------------------------------------------------------------
// Warnings and errors
// ---------------------------------------------------------------------------

const WARNING_CODES: Record<string, CartWarning["code"]> = {
  MERCHANDISE_NOT_ENOUGH_STOCK: "quantity-adjusted",
  MERCHANDISE_OUT_OF_STOCK: "out-of-stock",
  PRODUCT_UNAVAILABLE_IN_BUYER_LOCATION: "unavailable-in-market",
};

const isLineGid = (id: string | undefined): id is string =>
  !!id && id.startsWith("gid://shopify/CartLine/");

/** Fall back to a kebab-cased engine code for codes we do not normalize. */
const kebab = (code: string) => code.toLowerCase().replace(/_/g, "-");

function findLine(lines: readonly CartLine[] | undefined, id: string): CartLine | undefined {
  for (const l of lines ?? []) {
    if (l.id === id) return l;
    if (l.components?.length) {
      const nested = findLine(l.components, id);
      if (nested) return nested;
    }
  }
  return undefined;
}

/**
 * Shopify `CartWarning`s → normalized warnings. `DISCOUNT_*` warnings are
 * sticky (Shopify repeats them on every mutation and they do not name the code),
 * so they are dropped here; discount ops derive per-code warnings instead.
 */
export function warnings(list: SWarning[] | undefined, c: Cart | null): CartWarning[] {
  const out: CartWarning[] = [];
  for (const w of list ?? []) {
    if (w.code.startsWith("DISCOUNT_")) continue;
    const warning: CartWarning = {
      code: WARNING_CODES[w.code] ?? kebab(w.code),
      message: w.message,
    };
    if (isLineGid(w.target)) {
      warning.lineId = w.target;
      const l = findLine(c?.lines, w.target);
      if (warning.code === "quantity-adjusted" && l) warning.actual = l.quantity;
    }
    out.push(warning);
  }
  return out;
}

/** `applicable: false` codes among those just requested → `discount-not-applicable`. */
export function discountWarnings(requested: readonly string[], c: Cart | null): CartWarning[] {
  if (!c) return [];
  const asked = new Set(requested.map(r => r.toLowerCase()));
  return c.discountCodes
    .filter(d => !d.applicable && asked.has(d.code.toLowerCase()))
    .map(d => ({
      code: "discount-not-applicable",
      message: `Discount code "${d.code}" is not applicable to this cart.`,
      discountCode: d.code,
    }));
}

const ERROR_CODES: Record<string, string> = {
  SERVICE_UNAVAILABLE: "transport",
  MISSING_CUSTOMER_ACCESS_TOKEN: "unauthenticated",
};

/**
 * Throw the first `userErrors` entry as a `CommerceError`. A `cartId` error
 * with no cart means the cart is gone (expired, completed, or bad key).
 * `lineIds` maps `["lines", "<i>", …]` field paths back to the caller's line id.
 */
export function throwUserErrors(
  payload: Pick<SCartPayload, "cart" | "userErrors">,
  lineIds?: readonly (string | undefined)[],
): void {
  const errs = payload.userErrors ?? [];
  if (!errs.length) return;
  const first = errs[0]!;
  const field = first.field ?? undefined;
  const engineCode = first.code ?? undefined;
  const message = errs.map(e => e.message).join("; ");
  if (field?.[0] === "cartId" && !payload.cart)
    throw new CommerceError("cart-gone", message, { field: "cartId", engineCode, cause: errs });
  let lineId: string | undefined;
  if (field?.[0] === "lines" && field[1] !== undefined) lineId = lineIds?.[Number(field[1])];
  if (!lineId && field?.[0] === "lineIds" && field[1] !== undefined)
    lineId = lineIds?.[Number(field[1])];
  throw new CommerceError((engineCode && ERROR_CODES[engineCode]) || "invalid-input", message, {
    field: field?.join("."),
    lineId: isLineGid(lineId) ? lineId : undefined,
    engineCode,
    cause: errs,
  });
}

// ---------------------------------------------------------------------------
// Market helpers
// ---------------------------------------------------------------------------

const REGIONAL_LANGUAGES = new Set(["PT_BR", "PT_PT", "ZH_CN", "ZH_TW"]);

/** BCP 47 → Shopify `LanguageCode` (`pt-BR` → `PT_BR`, `en-US` → `EN`). */
export function toLanguageCode(tag: string | undefined): string | undefined {
  if (!tag) return undefined;
  const parts = tag.trim().replace(/_/g, "-").split("-");
  const lang = parts[0]?.toUpperCase();
  if (!lang) return undefined;
  const region = parts.find((p, i) => i > 0 && /^[A-Za-z]{2}$/.test(p))?.toUpperCase();
  const regional = region && `${lang}_${region}`;
  return regional && REGIONAL_LANGUAGES.has(regional) ? regional : lang;
}

/** Shopify `LanguageCode` → BCP 47 (`PT_BR` → `pt-BR`). */
export const fromLanguageCode = (code: string): string => {
  const [lang, region] = code.split("_");
  return region ? `${lang!.toLowerCase()}-${region.toUpperCase()}` : lang!.toLowerCase();
};
