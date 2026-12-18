import preview from "../../../.storybook/preview.js";
import { readme } from "./readme.ts";
import { CartDrawer } from "./examples/cart-drawer.js";
import CartDrawerSource from "./examples/cart-drawer.tsx?raw";
import { ProductDetail } from "./examples/pdp.js";
import ProductDetailSource from "./examples/pdp.tsx?raw";
import { ListingWithFacets } from "./examples/plp-facets.js";
import ListingWithFacetsSource from "./examples/plp-facets.tsx?raw";
import { MarketSwitcher } from "./examples/market-switcher.js";
import MarketSwitcherSource from "./examples/market-switcher.tsx?raw";
import { DiscountCode } from "./examples/discount-code.js";
import DiscountCodeSource from "./examples/discount-code.tsx?raw";
import { Wishlist } from "./examples/wishlist.js";
import WishlistSource from "./examples/wishlist.tsx?raw";
import { MedusaStorefront } from "./examples/medusa-storefront.js";
import MedusaStorefrontSource from "./examples/medusa-storefront.tsx?raw";
import { ShopifyStorefront } from "./examples/shopify-storefront.js";
import ShopifyStorefrontSource from "./examples/shopify-storefront.tsx?raw";
import StorefrontSource from "./examples/storefront.tsx?raw";

const meta = preview.meta({
  title: "Utilities/Commerce",
  tags: ["autodocs"],
  parameters: {
    layout: "centered",
    docs: { description: { component: readme } },
  },
});

export default meta;

const docs = (code: string, story: string) => ({
  docs: { source: { code, language: "tsx", type: "code" }, description: { story } },
});

export const Cart = meta.story({
  name: "Cart drawer",
  render: CartDrawer,
  parameters: docs(
    CartDrawerSource,
    "`useCart()` over an in-memory engine with 450 ms latency. Quantities change immediately (optimistic lines) while totals dim until the engine returns them; money is never added up in the browser. The hoodie has 3 in stock, so adding more shows a `quantity-adjusted` warning with the server's value. Checkout returns the engine's handoff instead of navigating.",
  ),
});

export const Product = meta.story({
  name: "Product & variants",
  render: ProductDetail,
  parameters: docs(
    ProductDetailSource,
    "`createProduct` loads by slug and `createVariantSelection` resolves the selected options to a variant. Option values that lead to a sold-out combination (Large / White) are flagged, and the price and compare-at price follow the selected variant.",
  ),
});

export const Listing = meta.story({
  name: "Listing & facets",
  render: ListingWithFacets,
  parameters: docs(
    ListingWithFacetsSource,
    "`createCatalog` with a reactive collection, opaque facet tokens, declared sorts and cursor pagination. Any filter, sort or search change resets the cursor; the previous page stays visible (dimmed) while the next one loads.",
  ),
});

export const Markets = meta.story({
  name: "Market switcher",
  render: MarketSwitcher,
  parameters: docs(
    MarketSwitcherSource,
    "`useMarket()` lists the engine's markets. `switchMarket` moves the cart to the new market (the engine re-prices it) before committing the market, so the total and its currency change together and never snap back.",
  ),
});

export const Discounts = meta.story({
  name: "Discount codes",
  render: DiscountCode,
  parameters: docs(
    DiscountCodeSource,
    "`applyDiscount` / `removeDiscount`. The session hides whether the engine replaces the full code list or adds codes one at a time. A code the engine rejects comes back as a warning or `applicable: false`, not as a thrown error.",
  ),
});

export const SavedItems = meta.story({
  name: "Wishlist",
  render: Wishlist,
  parameters: docs(
    WishlistSource,
    "`createWishlist` with the local backend: saved items persist in localStorage and render empty during SSR and hydration, then load.",
  ),
});

export const Medusa = meta.story({
  name: "Medusa storefront",
  render: MedusaStorefront,
  parameters: docs(
    `${MedusaStorefrontSource}\n// ---- storefront.tsx (shared with the Shopify story) ----\n${StorefrontSource}`,
    "The real `@solid-primitives/commerce/medusa` adapter, talking to a fake Medusa v2 Store API that returns dummy data after a delay. Medusa has no hosted checkout, so checkout returns an `app` handoff: your app renders its own checkout route.",
  ),
});

export const Shopify = meta.story({
  name: "Shopify storefront",
  render: ShopifyStorefront,
  parameters: docs(
    `${ShopifyStorefrontSource}\n// ---- storefront.tsx (shared with the Medusa story) ----\n${StorefrontSource}`,
    "The same storefront component on the real `@solid-primitives/commerce/shopify` adapter, against [mock.shop](https://mock.shop) (Shopify's public Storefront API demo; requires network). Checkout returns a redirect to the hosted checkout.",
  ),
});
