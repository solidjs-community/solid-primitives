import { compareMoney, priceDisplayFrom, toMoney } from "../../money.ts";
import type {
  Availability,
  Cart,
  CartLine,
  Customer,
  DiscountCode,
  Image,
  Money,
  Product,
  ProductOption,
  ProductSummary,
  Selection,
  Variant,
} from "../../types.ts";

/*
 * Medusa v2 Store API shapes (only the fields the adapter reads) and their
 * mapping to the normalized domain. Shapes verified against the Store API
 * OpenAPI spec (openapi.full.yaml, v2.24.2): StoreCart, StoreCartLineItem,
 * StoreCartPromotion, StoreProduct, StoreProductVariant, StoreCalculatedPrice.
 */

/** Medusa serializes BigNumber amounts as JSON numbers; strings are accepted defensively. */
export type MedusaAmount = number | string;

export interface MedusaCalculatedPrice {
  id?: string;
  calculated_amount: MedusaAmount | null;
  original_amount: MedusaAmount | null;
  currency_code: string;
  is_calculated_price_tax_inclusive?: boolean;
  calculated_price?: { price_list_type?: string | null } | null;
}

export interface MedusaOptionValue {
  id: string;
  value: string;
  option_id?: string | null;
  option?: { id: string; title: string } | null;
}

export interface MedusaVariant {
  id: string;
  title: string | null;
  sku?: string | null;
  product_id?: string;
  manage_inventory?: boolean | null;
  allow_backorder?: boolean | null;
  inventory_quantity?: number | null;
  options?: MedusaOptionValue[] | null;
  calculated_price?: MedusaCalculatedPrice | null;
  thumbnail?: string | null;
  images?: { id?: string; url: string }[] | null;
}

export interface MedusaProduct {
  id: string;
  title: string;
  handle: string | null;
  subtitle?: string | null;
  description?: string | null;
  thumbnail?: string | null;
  images?: { id?: string; url: string; rank?: number }[] | null;
  options?:
    { id: string; title: string; values?: { id: string; value: string; rank?: number }[] }[] | null;
  variants?: MedusaVariant[] | null;
  collection_id?: string | null;
}

export interface MedusaLineItem {
  id: string;
  title: string;
  subtitle?: string | null;
  thumbnail?: string | null;
  quantity: number;
  product_id?: string | null;
  product_title?: string | null;
  product_handle?: string | null;
  variant_id?: string | null;
  variant_title?: string | null;
  variant_sku?: string | null;
  variant?: MedusaVariant | null;
  unit_price: MedusaAmount;
  compare_at_unit_price?: MedusaAmount | null;
  is_tax_inclusive?: boolean;
  metadata?: Record<string, unknown> | null;
  subtotal?: MedusaAmount;
  total?: MedusaAmount;
}

export interface MedusaPromotion {
  id: string;
  code?: string | null;
  is_automatic?: boolean;
  application_method?: { value?: MedusaAmount; type?: string; currency_code?: string } | null;
}

export interface MedusaCart {
  id: string;
  region_id?: string | null;
  region?: { id: string; name?: string; currency_code: string; automatic_taxes?: boolean } | null;
  customer_id?: string | null;
  email?: string | null;
  currency_code: string;
  completed_at?: string | null;
  items?: MedusaLineItem[] | null;
  promotions?: MedusaPromotion[] | null;
  shipping_methods?: unknown[] | null;
  shipping_address?: { country_code?: string | null } | null;
  item_subtotal?: MedusaAmount;
  subtotal?: MedusaAmount;
  total?: MedusaAmount;
  tax_total?: MedusaAmount;
  shipping_total?: MedusaAmount;
  discount_total?: MedusaAmount;
}

export interface MedusaCustomer {
  id: string;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
}

/** Raw payload types exposed through `includeRaw`. */
export interface MedusaRaw {
  product: MedusaProduct;
  variant: MedusaVariant;
  listItem: MedusaProduct;
  cart: MedusaCart;
  line: MedusaLineItem;
  customer: MedusaCustomer;
}

export interface MapOptions {
  includeRaw?: boolean;
}

/** Major-unit number/string → Money (shortest round-trip, upper-cased currency). `null`/missing → undefined. */
export function medusaMoney(
  amount: MedusaAmount | null | undefined,
  currencyCode: string,
): Money | undefined {
  if (amount === null || amount === undefined || amount === "") return undefined;
  return toMoney({ decimal: amount, currencyCode });
}

const img = (url: string | null | undefined, alt?: string): Image | undefined =>
  url ? (alt ? { url, alt } : { url }) : undefined;

/** `allow_backorder || !manage_inventory || inventory_quantity > 0`. */
export function variantAvailability(v: MedusaVariant): Availability {
  const managed = v.manage_inventory !== false && v.manage_inventory != null;
  const qty = typeof v.inventory_quantity === "number" ? v.inventory_quantity : undefined;
  const backorder = !!v.allow_backorder;
  if (!managed) return { forSale: true, backorder };
  const forSale = backorder || (qty !== undefined && qty > 0);
  const a: Availability = { forSale, backorder, quantity: qty ?? null };
  if (qty !== undefined) a.level = qty > 0 ? "in" : "out";
  return a;
}

/** option_id → option title, from the product's options (variants only carry `option_id`). */
export function optionTitles(p: Pick<MedusaProduct, "options">): Map<string, string> {
  return new Map((p.options ?? []).map(o => [o.id, o.title]));
}

export function variantSelection(v: MedusaVariant, titles: Map<string, string>): Selection {
  const sel: Selection = {};
  for (const ov of v.options ?? []) {
    const name = (ov.option_id && titles.get(ov.option_id)) || ov.option?.title;
    if (name) sel[name] = ov.value;
  }
  return sel;
}

function variantPrices(v: MedusaVariant): { price?: Money; compareAt?: Money } {
  const cp = v.calculated_price;
  if (!cp) return {};
  const price = medusaMoney(cp.calculated_amount, cp.currency_code);
  if (!price) return {};
  const original = medusaMoney(cp.original_amount, cp.currency_code);
  return original && compareMoney(original, price) > 0 ? { price, compareAt: original } : { price };
}

export function mapVariant(
  v: MedusaVariant,
  titles: Map<string, string>,
  o: MapOptions = {},
): Variant<MedusaRaw> {
  const out: Variant<MedusaRaw> = {
    id: v.id,
    title: v.title ?? "",
    selection: variantSelection(v, titles),
    availability: variantAvailability(v),
    ...variantPrices(v),
  };
  if (v.sku) out.sku = v.sku;
  const image = img(v.thumbnail ?? v.images?.[0]?.url);
  if (image) out.image = image;
  if (o.includeRaw) out.raw = v;
  return out;
}

function mapOptions(p: MedusaProduct): ProductOption[] {
  return (p.options ?? []).map(opt => ({
    id: opt.id,
    name: opt.title,
    values: [...(opt.values ?? [])]
      .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
      .map(val => ({ id: val.id, label: val.value })),
  }));
}

export function mapProductSummary(p: MedusaProduct, o: MapOptions = {}): ProductSummary<MedusaRaw> {
  const titles = optionTitles(p);
  const variants = (p.variants ?? []).map(v => mapVariant(v, titles));
  const out: ProductSummary<MedusaRaw> = { id: p.id, title: p.title };
  if (p.handle) out.slug = p.handle;
  const image = img(p.thumbnail ?? p.images?.[0]?.url, p.title);
  if (image) out.image = image;
  const price = priceDisplayFrom(variants);
  if (price) out.price = price;
  if (variants.length) out.availableForSale = variants.some(v => v.availability.forSale);
  if (o.includeRaw) out.raw = p;
  return out;
}

export function mapProduct(p: MedusaProduct, o: MapOptions = {}): Product<MedusaRaw> {
  const titles = optionTitles(p);
  const variants = (p.variants ?? []).map(v => mapVariant(v, titles, o));
  const images = [...(p.images ?? [])]
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .map(i => ({ url: i.url, alt: p.title }));
  const out: Product<MedusaRaw> = {
    id: p.id,
    title: p.title,
    images,
    options: mapOptions(p),
    variants,
    // The Store API returns every variant of a product (no first-N truncation).
    variantsComplete: true,
  };
  if (p.handle) out.slug = p.handle;
  const image = img(p.thumbnail ?? images[0]?.url, p.title);
  if (image) out.image = image;
  const price = priceDisplayFrom(variants);
  if (price) out.price = price;
  if (variants.length) out.availableForSale = variants.some(v => v.availability.forSale);
  // Medusa product descriptions are plain text.
  if (p.description) out.description = { format: "text", value: p.description };
  if (o.includeRaw) out.raw = p;
  return out;
}

/** Line metadata with string values only (normalized `attributes`). */
function attributesOf(
  meta: Record<string, unknown> | null | undefined,
): Record<string, string> | undefined {
  if (!meta) return undefined;
  const entries = Object.entries(meta).filter(
    (e): e is [string, string] => typeof e[1] === "string",
  );
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function mapLine(
  item: MedusaLineItem,
  currency: string,
  o: MapOptions = {},
): CartLine<MedusaRaw> {
  const line: CartLine<MedusaRaw> = {
    id: item.id,
    merchandiseId: item.variant_id ?? item.id,
    title: item.product_title ?? item.title,
    quantity: item.quantity,
  };
  if (item.product_id) line.productId = item.product_id;
  if (item.variant_title) line.variantTitle = item.variant_title;
  const image = img(item.thumbnail);
  if (image) line.image = image;
  if (item.variant?.options?.length) {
    const sel = variantSelection(item.variant, new Map());
    if (Object.keys(sel).length) line.selection = sel;
  }
  const attributes = attributesOf(item.metadata);
  if (attributes) line.attributes = attributes;
  const cost: NonNullable<CartLine["cost"]> = {};
  const unit = medusaMoney(item.unit_price, currency);
  if (unit) cost.unit = unit;
  const compareAt = medusaMoney(item.compare_at_unit_price, currency);
  if (compareAt && unit && compareMoney(compareAt, unit) > 0) cost.compareAtUnit = compareAt;
  const subtotal = medusaMoney(item.subtotal, currency);
  if (subtotal) cost.subtotal = subtotal;
  const total = medusaMoney(item.total, currency);
  if (total) cost.total = total;
  if (Object.keys(cost).length) line.cost = cost;
  if (o.includeRaw) line.raw = item;
  return line;
}

/** Shopper-entered promotion codes (automatic promotions are excluded: they are not codes). */
export function promotionCodes(cart: Pick<MedusaCart, "promotions">): string[] {
  return (cart.promotions ?? []).filter(p => !p.is_automatic && p.code).map(p => p.code as string);
}

/**
 * A non-secret, stable display id for a cart. The Medusa cart id IS the
 * credential (anyone holding it can mutate the cart), so it never appears on
 * `Cart`; `publicId` is a 64-bit FNV-1a digest of it.
 */
export function publicCartId(cartId: string): string {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < cartId.length; i++) {
    h ^= BigInt(cartId.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return `medusa_${h.toString(16).padStart(16, "0")}`;
}

export interface MapCartOptions extends MapOptions {
  loggedIn?: boolean;
}

export function mapCart(c: MedusaCart, o: MapCartOptions = {}): Cart<MedusaRaw> {
  const currency = c.currency_code.toUpperCase();
  const lines = (c.items ?? []).map(i => mapLine(i, currency, o));
  const totals: Cart["totals"] = {
    // Taxes and shipping depend on address + shipping method chosen at checkout.
    estimated: !(c.shipping_methods?.length && c.shipping_address),
  };
  const set = (
    k: "merchandiseSubtotal" | "total" | "tax" | "shipping" | "discount",
    v?: MedusaAmount,
  ) => {
    const m = medusaMoney(v, currency);
    if (m) totals[k] = m;
  };
  set("merchandiseSubtotal", c.item_subtotal);
  set("discount", c.discount_total);
  set("shipping", c.shipping_total);
  set("tax", c.tax_total);
  set("total", c.total);
  const items = c.items ?? [];
  if (items.length && items.every(i => typeof i.is_tax_inclusive === "boolean"))
    totals.taxIncluded = items.every(i => i.is_tax_inclusive);
  const discountCodes: DiscountCode[] = promotionCodes(c).map(code => ({ code, applicable: true }));
  const cart: Cart<MedusaRaw> = {
    publicId: publicCartId(c.id),
    lines,
    totalQuantity: lines.reduce((n, l) => n + l.quantity, 0),
    totals,
    currencyCode: currency,
    discountCodes,
  };
  const country = c.shipping_address?.country_code;
  if (c.email || country || o.loggedIn) {
    cart.buyer = { loggedIn: !!o.loggedIn && !!c.customer_id };
    if (c.email) cart.buyer.email = c.email;
    if (country) cart.buyer.country = country.toUpperCase();
  }
  if (o.includeRaw) cart.raw = c;
  return cart;
}

export function mapCustomer(c: MedusaCustomer, o: MapOptions = {}): Customer<MedusaRaw> {
  const out: Customer<MedusaRaw> = { id: c.id };
  if (c.email) out.email = c.email;
  if (c.first_name) out.firstName = c.first_name;
  if (c.last_name) out.lastName = c.last_name;
  if (o.includeRaw) out.raw = c;
  return out;
}
