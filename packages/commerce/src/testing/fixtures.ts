import type { ID, MarketOption, Money, Product, Selection, Variant } from "../types.ts";

const usd = (amount: string): Money => ({ amount, currencyCode: "USD" });

/**
 * An inline SVG placeholder, so fixture images render offline and in demos without a real host.
 */
function placeholderImage(title: string): string {
  let hue = 0;
  for (const ch of title) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">` +
    `<rect width="400" height="400" fill="hsl(${hue} 45% 88%)"/>` +
    `<text x="200" y="215" font-family="system-ui,sans-serif" font-size="40" text-anchor="middle" fill="hsl(${hue} 35% 30%)">${title}</text>` +
    `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function makeProduct(p: {
  key: string;
  title: string;
  options: Record<string, string[]>;
  price: string | ((sel: Selection) => string);
  compareAt?: string;
  unavailable?: (sel: Selection) => boolean;
  stock?: (sel: Selection) => number | null | undefined;
}): Product {
  const names = Object.keys(p.options);
  let combos: Selection[] = [{}];
  for (const name of names)
    combos = combos.flatMap(c => p.options[name]!.map(v => ({ ...c, [name]: v })));
  const image = {
    url: placeholderImage(p.title),
    alt: p.title,
    width: 800,
    height: 800,
  };
  const variants: Variant[] = combos.map(sel => {
    const values = names.map(n => sel[n]!);
    const forSale = !p.unavailable?.(sel);
    const quantity = p.stock?.(sel);
    const v: Variant = {
      id: ["var", p.key, ...values.map(s => s.toLowerCase())].join("_"),
      sku: [p.key, ...values].join("-").toUpperCase(),
      title: values.length ? values.join(" / ") : "Default",
      selection: sel,
      price: usd(typeof p.price === "function" ? p.price(sel) : p.price),
      availability: {
        forSale,
        ...(quantity !== undefined ? { quantity } : {}),
        level: !forSale ? "out" : quantity != null && quantity <= 5 ? "low" : "in",
      },
      image,
    };
    if (p.compareAt) v.compareAt = usd(p.compareAt);
    return v;
  });
  return {
    id: `prod_${p.key}`,
    slug: p.key.replace(/_/g, "-"),
    title: p.title,
    image,
    images: [image],
    description: { format: "text", value: `${p.title} from the memory store.` },
    options: names.map(name => ({
      id: `opt_${p.key}_${name.toLowerCase()}`,
      name,
      values: p.options[name]!.map(label => ({
        id: `${name.toLowerCase()}_${label.toLowerCase()}`,
        label,
      })),
    })),
    variants,
    variantsComplete: true,
    availableForSale: variants.some(v => v.availability.forSale),
  };
}

/** Six fixture products with Size/Color options; some variants are unavailable or stock-limited. */
export const sampleProducts: Product[] = [
  makeProduct({
    key: "classic_tee",
    title: "Classic Tee",
    options: { Size: ["S", "M", "L"], Color: ["Black", "White"] },
    price: "25.00",
    compareAt: "30.00",
    unavailable: s => s.Size === "L" && s.Color === "White",
  }),
  makeProduct({
    key: "hoodie",
    title: "Hoodie",
    options: { Size: ["S", "M", "L"], Color: ["Grey"] },
    price: "60.00",
    stock: s => (s.Size === "M" ? 3 : 50),
  }),
  makeProduct({ key: "cap", title: "Cap", options: { Color: ["Red", "Blue"] }, price: "20.00" }),
  makeProduct({
    key: "socks",
    title: "Socks",
    options: { Size: ["M", "L"] },
    price: s => (s.Size === "M" ? "8.50" : "9.50"),
  }),
  makeProduct({ key: "tote_bag", title: "Tote Bag", options: {}, price: "15.00" }),
  makeProduct({
    key: "discontinued_mug",
    title: "Discontinued Mug",
    options: { Color: ["White"] },
    price: "12.00",
    unavailable: () => true,
  }),
];

/** Collection handles for {@link sampleProducts}. */
export const sampleCollections: Record<string, ID[]> = {
  all: sampleProducts.map(p => p.id),
  apparel: ["prod_classic_tee", "prod_hoodie", "prod_socks"],
  accessories: ["prod_cap", "prod_tote_bag", "prod_discontinued_mug"],
};

/** Markets served by the memory engine. */
export const sampleMarkets: MarketOption[] = [
  {
    id: "us",
    label: "United States",
    market: { country: "US", language: "en", currencyCode: "USD" },
    currency: { code: "USD", symbol: "$" },
  },
  {
    id: "ca",
    label: "Canada",
    market: { country: "CA", language: "en", currencyCode: "CAD" },
    currency: { code: "CAD", symbol: "$" },
  },
  {
    id: "gb",
    label: "United Kingdom",
    market: { country: "GB", language: "en", currencyCode: "GBP" },
    currency: { code: "GBP", symbol: "£" },
  },
  {
    id: "de",
    label: "Germany",
    market: { country: "DE", language: "de", currencyCode: "EUR" },
    currency: { code: "EUR", symbol: "€" },
  },
];
