import { describe, expect, it } from "vitest";
import { flush, Loading, runWithOwner } from "solid-js";
import { render } from "@solidjs/web";
import {
  CommerceProvider,
  memoryCartRefStorage,
  useCommerce,
  type Commerce,
} from "../src/index.ts";
import { makeMemoryAdapter } from "../src/testing/index.ts";

const settle = async (rounds = 40) => {
  for (let i = 0; i < rounds; i++) {
    await new Promise(resolve => setTimeout(resolve, 5));
    flush();
  }
};

describe("market switch with a mounted cart reader", () => {
  // Regression: with an observer, the cart memo recomputes inside the switch's transition,
  // where the session's market getter still returned the previous (committed) market.
  // The moved cart's ref lives only under the new scope, so the cart loaded as null.
  it("keeps the cart and re-prices it in the new market", async () => {
    let commerce!: Commerce;
    const Reader = () => {
      commerce = useCommerce();
      return (
        <Loading fallback="loading">
          <b id="count">{commerce.cart.count()}</b>
          <b id="total">{commerce.cart.totals()?.total?.amount ?? "-"}</b>
          <b id="country">{commerce.market().country}</b>
        </Loading>
      );
    };
    const el = document.createElement("div");
    const dispose = render(
      () => (
        <CommerceProvider
          adapter={makeMemoryAdapter({ latency: 20 })}
          market={{ country: "US", language: "en", currencyCode: "USD" }}
          cartRefStorage={memoryCartRefStorage()}
          marketCookie={false}
        >
          <Reader />
        </CommerceProvider>
      ),
      el,
    );
    const text = (id: string) => el.querySelector(`#${id}`)?.textContent;
    try {
      await settle();
      await runWithOwner(null, () =>
        commerce.cart.add({ merchandiseId: "var_hoodie_s_grey", quantity: 1 }),
      );
      await settle();
      expect([text("count"), text("total"), text("country")]).toEqual(["1", "60.00", "US"]);

      const result = await runWithOwner(null, () =>
        commerce.switchMarket({ country: "DE", language: "de", currencyCode: "EUR" }),
      );
      await settle();
      expect(result.cart?.lines).toHaveLength(1);
      expect(commerce.cart.cart()?.lines).toHaveLength(1);
      expect(commerce.cart.cart()?.currencyCode).toBe("EUR");
      expect([text("count"), text("country")]).toEqual(["1", "DE"]);
      expect(text("total")).not.toBe("-");
    } finally {
      dispose();
    }
  });
});
