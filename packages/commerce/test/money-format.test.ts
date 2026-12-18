import { afterEach, describe, expect, it, vi } from "vitest";
import { createComponent, createEffect, createRoot, createSignal, flush } from "solid-js";
import { render } from "@solidjs/web";
import { CommerceProvider, createCommerce } from "../src/context.ts";
import { memoryCartRefStorage } from "../src/cart/storage.ts";
import { createMoneyFormat } from "../src/format-reactive.ts";
import type { MoneyFormatOptions } from "../src/format.ts";
import { makeMemoryAdapter } from "../src/testing/index.ts";
import type { Market, Money } from "../src/types.ts";

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
  flush();
  vi.unstubAllGlobals();
});

const usd = (amount: string): Money => ({ amount, currencyCode: "USD" });
const intl = (locale: string, amount: number, currency = "USD") =>
  new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);

/** Runs `fn` inside a `<CommerceProvider>` whose market follows `market`. */
function withProvider<T>(market: () => Market, fn: () => T): T {
  const commerce = createCommerce({
    adapter: makeMemoryAdapter({ latency: 1 }),
    market,
    cartRefStorage: memoryCartRefStorage(),
    marketCookie: false,
  });
  disposers.push(commerce.dispose);
  let out!: T;
  const dispose = render(
    () =>
      createComponent(CommerceProvider, {
        value: commerce,
        get children() {
          return createComponent(() => {
            out = fn();
            return null;
          }, {});
        },
      }),
    document.createElement("div"),
  );
  disposers.push(dispose);
  flush();
  return out;
}

describe("createMoneyFormat", () => {
  it("returns '' for undefined", () => {
    const fmt = createMoneyFormat({ locale: "en-US" });
    expect(fmt()).toBe("");
    expect(fmt(undefined)).toBe("");
  });

  it("outside a provider, defaults to navigator.language", () => {
    vi.stubGlobal("navigator", { ...navigator, language: "de-DE" });
    const fmt = createMoneyFormat();
    expect(fmt(usd("1234.5"))).toBe(intl("de-DE", 1234.5));
  });

  it("falls back to en-US without a navigator language", () => {
    vi.stubGlobal("navigator", { ...navigator, language: "" });
    expect(createMoneyFormat()(usd("19.99"))).toBe("$19.99");
  });

  it("an explicit locale and the other options pass through to makeMoneyFormatter", () => {
    const fmt = createMoneyFormat({ locale: "en-US", trimZeros: true, currencyDisplay: "code" });
    expect(fmt(usd("19.00"))).toMatch(/^USD\s?19$/);
    expect(fmt(usd("19.50"))).toMatch(/^USD\s?19\.50$/);
    // Exact decimal strings, never floats.
    expect(createMoneyFormat({ locale: "en-US" })(usd("0.30000000000000004"))).toBe("$0.30");
    // Non-ISO codes get the suffix fallback.
    expect(createMoneyFormat({ locale: "en-US" })({ amount: "19", currencyCode: "USDC" })).toBe(
      "19.00 USDC",
    );
  });

  it("accessor options are read on every call (reactive)", () => {
    const [opts, setOpts] = createSignal<MoneyFormatOptions>({ locale: "en-US" });
    const seen: string[] = [];
    createRoot(dispose => {
      disposers.push(dispose);
      const fmt = createMoneyFormat(opts);
      createEffect(
        () => fmt(usd("19.00")),
        v => void seen.push(v),
      );
    });
    flush();
    setOpts({ locale: "en-US", trimZeros: true });
    flush();
    expect(seen).toEqual(["$19.00", "$19"]);
  });

  it("uses the provider market's language (plus its country) and follows market changes", () => {
    const [market, setMarket] = createSignal<Market>({
      country: "US",
      language: "en",
      currencyCode: "USD",
    });
    const seen: string[] = [];
    withProvider(market, () => {
      const fmt = createMoneyFormat();
      createEffect(
        () => fmt(usd("1234.5")),
        v => void seen.push(v),
      );
    });
    expect(seen).toEqual([intl("en-US", 1234.5)]);

    setMarket({ country: "CA", language: "fr", currencyCode: "CAD" });
    flush();
    expect(seen.at(-1)).toBe(intl("fr-CA", 1234.5));

    // A language with its own region wins over the country.
    setMarket({ country: "CA", language: "de-CH", currencyCode: "CAD" });
    flush();
    expect(seen.at(-1)).toBe(intl("de-CH", 1234.5));
    expect(seen).toHaveLength(3);
  });

  it("an explicit locale wins over the market language", () => {
    const fmt = withProvider(
      () => ({ country: "FR", language: "fr", currencyCode: "EUR" }),
      () => createMoneyFormat({ locale: "en-US" }),
    );
    expect(fmt(usd("19.99"))).toBe("$19.99");
  });

  it("a market without a language falls back to the runtime locale", () => {
    vi.stubGlobal("navigator", { ...navigator, language: "en-GB" });
    const fmt = withProvider(
      () => ({ country: "GB", currencyCode: "GBP" }),
      () => createMoneyFormat(),
    );
    expect(fmt({ amount: "5", currencyCode: "GBP" })).toBe(intl("en-GB", 5, "GBP"));
  });
});
