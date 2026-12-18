import { shopifyAdapter } from "@solid-primitives/commerce/shopify";
import { DemoStore } from "./shared.tsx";
import { Storefront } from "./storefront.tsx";

export function ShopifyStorefront() {
  // The real Shopify adapter against mock.shop, Shopify's public demo of the
  // Storefront API (no token needed). In an app, use your store domain and a
  // public `storefrontToken`.
  const adapter = shopifyAdapter({ storeDomain: "mock.shop" });
  return (
    // mock.shop serves a single market: Canada, priced in CAD.
    <DemoStore adapter={adapter} market={{ country: "CA", language: "en", currencyCode: "CAD" }}>
      <Storefront locale="en-CA" />
    </DemoStore>
  );
}
