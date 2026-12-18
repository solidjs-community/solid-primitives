import { medusaAdapter } from "@solid-primitives/commerce/medusa";
import { FAKE_MEDUSA_URL, makeFakeMedusaFetch } from "../fake-medusa.ts";
import { DemoStore } from "./shared.tsx";
import { Storefront } from "./storefront.tsx";

export function MedusaStorefront() {
  // The real Medusa adapter, talking to a fake Store API that answers with dummy
  // data after a short delay. In an app, drop `fetch` and point `baseUrl` at your
  // Medusa server.
  const adapter = medusaAdapter({
    baseUrl: FAKE_MEDUSA_URL,
    publishableKey: "pk_demo",
    fetch: makeFakeMedusaFetch({ latency: 400 }),
  });
  return (
    <DemoStore adapter={adapter} market={{ country: "US", language: "en", currencyCode: "USD" }}>
      <Storefront locale="en-US" />
    </DemoStore>
  );
}
