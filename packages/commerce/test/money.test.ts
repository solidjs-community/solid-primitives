import { afterEach, describe, expect, it } from "vitest";
import { isCommerceError } from "../src/errors.ts";
import {
  _setStringInputSupport,
  formatDecimalManually,
  formatMoney,
  formatPrice,
  getMoneyNumberFormat,
  makeMoneyFormatter,
} from "../src/format.ts";
import {
  compareMoney,
  currencyFractionDigits,
  discountPercent,
  isZeroMoney,
  maxMoney,
  minMoney,
  moneyToMinor,
  priceDisplayFrom,
  toMoney,
} from "../src/money.ts";
import type { Money, MoneyInput } from "../src/types.ts";

const usd = (amount: string): Money => ({ amount, currencyCode: "USD" });

describe("toMoney", () => {
  const table: [string, MoneyInput, string, string][] = [
    ["Shopify decimal string", { decimal: "29.999", currencyCode: "usd" }, "29.999", "USD"],
    ["trailing zeros kept", { decimal: "19.90", currencyCode: "USD" }, "19.90", "USD"],
    ["Medusa number", { decimal: 10.5, currencyCode: "eur" }, "10.5", "EUR"],
    // 0.1 + 0.2 IS the shortest round trip of the float it produces. toMoney preserves
    // what it is given; adapters must pass engine-native values, not client sums.
    [
      "float noise preserved",
      { decimal: 0.1 + 0.2, currencyCode: "USD" },
      "0.30000000000000004",
      "USD",
    ],
    ["number exponent small", { decimal: 1e-7, currencyCode: "USD" }, "0.0000001", "USD"],
    [
      "number exponent big",
      { decimal: 1e21, currencyCode: "USD" },
      "1000000000000000000000",
      "USD",
    ],
    ["number 1.5e-7", { decimal: 1.5e-7, currencyCode: "USD" }, "0.00000015", "USD"],
    ["string exponent", { decimal: "1.25e2", currencyCode: "USD" }, "125", "USD"],
    ["leading zeros", { decimal: "007.50", currencyCode: "USD" }, "7.50", "USD"],
    ["leading dot", { decimal: ".5", currencyCode: "USD" }, "0.5", "USD"],
    ["negative decimal", { decimal: "-12.30", currencyCode: "USD" }, "-12.30", "USD"],
    ["negative number", { decimal: -4.2, currencyCode: "USD" }, "-4.2", "USD"],
    ["-0 string", { decimal: "-0", currencyCode: "USD" }, "0", "USD"],
    ["-0.00 string", { decimal: "-0.00", currencyCode: "USD" }, "0.00", "USD"],
    ["-0 number", { decimal: -0, currencyCode: "USD" }, "0", "USD"],
    ["CT centAmount", { minor: 1999, fractionDigits: 2, currencyCode: "USD" }, "19.99", "USD"],
    [
      "CT highPrecision",
      { minor: 1999999, fractionDigits: 5, currencyCode: "USD" },
      "19.99999",
      "USD",
    ],
    ["minor small", { minor: 5, fractionDigits: 2, currencyCode: "USD" }, "0.05", "USD"],
    ["minor round", { minor: 1000, fractionDigits: 2, currencyCode: "USD" }, "10.00", "USD"],
    ["JPY 0 digits", { minor: 1500, fractionDigits: 0, currencyCode: "jpy" }, "1500", "JPY"],
    ["KWD 3 digits", { minor: 12345, fractionDigits: 3, currencyCode: "KWD" }, "12.345", "KWD"],
    [
      "Vendure precision 3",
      { minor: 1999, fractionDigits: 3, currencyCode: "USD" },
      "1.999",
      "USD",
    ],
    ["negative minor", { minor: -250, fractionDigits: 2, currencyCode: "USD" }, "-2.50", "USD"],
    ["-0 minor", { minor: -0, fractionDigits: 2, currencyCode: "USD" }, "0.00", "USD"],
    [
      "bigint minor beyond 2^53",
      { minor: 123456789012345678901n, fractionDigits: 2, currencyCode: "USD" },
      "1234567890123456789.01",
      "USD",
    ],
    ["non-ISO currency", { decimal: "19", currencyCode: "usdc" }, "19", "USDC"],
  ];

  it.each(table)("%s", (_, input, amount, currencyCode) => {
    expect(toMoney(input)).toEqual({ amount, currencyCode });
  });

  it("rejects malformed and lossy input", () => {
    const bad: MoneyInput[] = [
      { decimal: "abc", currencyCode: "USD" },
      { decimal: "", currencyCode: "USD" },
      { decimal: "1,000.00", currencyCode: "USD" },
      { decimal: NaN, currencyCode: "USD" },
      { decimal: Infinity, currencyCode: "USD" },
      { minor: 1.5, fractionDigits: 2, currencyCode: "USD" },
      { minor: 2 ** 60, fractionDigits: 2, currencyCode: "USD" },
      { minor: 1, fractionDigits: -1, currencyCode: "USD" },
      { decimal: "1", currencyCode: "" },
    ];
    for (const input of bad) {
      let err: unknown;
      try {
        toMoney(input);
      } catch (e) {
        err = e;
      }
      expect(
        isCommerceError(err, "invalid-input"),
        JSON.stringify(input, (_, v) => v),
      ).toBe(true);
    }
  });
});

describe("moneyToMinor", () => {
  it("uses currency digits by default", () => {
    expect(moneyToMinor(usd("19.99"))).toBe(1999n);
    expect(moneyToMinor(usd("19.9"))).toBe(1990n);
    expect(moneyToMinor(usd("19"))).toBe(1900n);
    expect(moneyToMinor(usd("-2.5"))).toBe(-250n);
    expect(moneyToMinor({ amount: "1500", currencyCode: "JPY" })).toBe(1500n);
    expect(moneyToMinor({ amount: "12.345", currencyCode: "KWD" })).toBe(12345n);
    expect(moneyToMinor({ amount: "1", currencyCode: "USDC" })).toBe(100n);
  });

  it("accepts explicit digits and ignores trailing zeros", () => {
    expect(moneyToMinor(usd("19.99999"), 5)).toBe(1999999n);
    expect(moneyToMinor(usd("19.9900"))).toBe(1999n);
  });

  it("refuses to round", () => {
    expect(() => moneyToMinor(usd("29.999"))).toThrowError(/refusing to round/);
    expect(() => moneyToMinor({ amount: "1.5", currencyCode: "JPY" })).toThrow();
  });

  it("round-trips with toMoney", () => {
    const m = toMoney({ minor: 1999999n, fractionDigits: 5, currencyCode: "USD" });
    expect(moneyToMinor(m, 5)).toBe(1999999n);
  });

  it("currency digits", () => {
    expect(currencyFractionDigits("usd")).toBe(2);
    expect(currencyFractionDigits("JPY")).toBe(0);
    expect(currencyFractionDigits("KWD")).toBe(3);
    expect(currencyFractionDigits("USDC")).toBe(2);
  });
});

describe("compareMoney / isZeroMoney / discountPercent", () => {
  it("compares exactly across different scales", () => {
    expect(compareMoney(usd("10"), usd("10.00"))).toBe(0);
    expect(compareMoney(usd("10.001"), usd("10"))).toBe(1);
    expect(compareMoney(usd("-1"), usd("0.5"))).toBe(-1);
    expect(compareMoney(usd("0.30000000000000004"), usd("0.3"))).toBe(1);
    expect(compareMoney(usd("99999999999999999999.01"), usd("99999999999999999999.02"))).toBe(-1);
  });

  it("throws on currency mismatch", () => {
    let err: unknown;
    try {
      compareMoney(usd("1"), { amount: "1", currencyCode: "EUR" });
    } catch (e) {
      err = e;
    }
    expect(isCommerceError(err, "invalid-input")).toBe(true);
  });

  it("isZeroMoney", () => {
    expect(isZeroMoney(usd("0"))).toBe(true);
    expect(isZeroMoney(usd("0.00"))).toBe(true);
    expect(isZeroMoney(usd("0.01"))).toBe(false);
  });

  it("discountPercent", () => {
    expect(discountPercent(usd("15"), usd("20"))).toBe(25);
    expect(discountPercent(usd("19.99"), usd("29.99"))).toBe(33); // 33.34 floored
    expect(discountPercent(usd("0"), usd("10"))).toBe(100);
    expect(discountPercent(usd("9.99"), usd("10"))).toBeUndefined(); // 0.1% rounds to 0
    expect(discountPercent(usd("20"), usd("20"))).toBeUndefined();
    expect(discountPercent(usd("25"), usd("20"))).toBeUndefined();
    expect(discountPercent(usd("15"), undefined)).toBeUndefined();
    expect(discountPercent(usd("15"), { amount: "20", currencyCode: "EUR" })).toBeUndefined();
  });
});

describe("price helpers", () => {
  it("min/max skip undefined", () => {
    expect(minMoney([usd("3"), undefined, usd("1.5"), usd("2")])).toEqual(usd("1.5"));
    expect(maxMoney([usd("3"), undefined, usd("1.5")])).toEqual(usd("3"));
    expect(minMoney([])).toBeUndefined();
  });

  it("priceDisplayFrom", () => {
    expect(priceDisplayFrom([])).toBeUndefined();
    expect(priceDisplayFrom([{}])).toBeUndefined();
    expect(
      priceDisplayFrom([{ price: usd("10") }, { price: usd("10.00"), compareAt: usd("12") }]),
    ).toEqual({
      kind: "single",
      price: usd("10"),
      compareAt: usd("12"),
    });
    expect(priceDisplayFrom([{ price: usd("20") }, { price: usd("10") }, {}])).toEqual({
      kind: "range",
      min: usd("10"),
      max: usd("20"),
    });
  });
});

describe("formatting", () => {
  afterEach(() => _setStringInputSupport(undefined));

  const cases: [string, Money, string, string][] = [
    ["USD", usd("19.99"), "$19.99", "19,99 $"],
    ["grouping", usd("1234567.5"), "$1,234,567.50", "1.234.567,50 $"],
    ["negative", usd("-12.3"), "-$12.30", "-12,30 $"],
    ["JPY", { amount: "1500", currencyCode: "JPY" }, "¥1,500", "1.500 ¥"],
    ["KWD", { amount: "12.345", currencyCode: "KWD" }, "KWD 12.345", "12,345 KWD"],
    ["USDC non-ISO", { amount: "19", currencyCode: "USDC" }, "19.00 USDC", "19,00 USDC"],
    ["29.999 display-rounds", usd("29.999"), "$30.00", "30,00 $"],
    [
      "beyond float precision",
      usd("12345678901234567890.12"),
      "$12,345,678,901,234,567,890.12",
      "12.345.678.901.234.567.890,12 $",
    ],
  ];

  const norm = (s: string) => s.replace(/[  ]/g, " ");

  for (const manual of [false, true]) {
    describe(manual ? "manual BigInt fallback" : "Intl string input", () => {
      it.each(cases)("%s", (_, m, enUS, deDE) => {
        _setStringInputSupport(!manual);
        expect(norm(formatMoney(m, { locale: "en-US" }))).toBe(enUS);
        expect(norm(formatMoney(m, { locale: "de-DE" }))).toBe(deDE);
      });

      it("trimZeros, digits options and currencyDisplay", () => {
        _setStringInputSupport(!manual);
        const fmt = makeMoneyFormatter({ locale: "en-US", trimZeros: true });
        expect(fmt(usd("19.00"))).toBe("$19");
        expect(fmt(usd("19"))).toBe("$19");
        expect(fmt(usd("19.5"))).toBe("$19.50");
        expect(fmt({ amount: "19.00", currencyCode: "USDC" })).toBe("19 USDC");
        expect(formatMoney(usd("19.99999"), { locale: "en-US", maximumFractionDigits: 5 })).toBe(
          "$19.99999",
        );
        expect(
          formatMoney(usd("0.30000000000000004"), { locale: "en-US", maximumFractionDigits: 20 }),
        ).toBe("$0.30000000000000004");
        expect(norm(formatMoney(usd("5"), { locale: "en-US", currencyDisplay: "code" }))).toBe(
          "USD 5.00",
        );
      });
    });
  }

  it("probe detects NumberFormat v3 string input on this runtime", async () => {
    const { supportsStringInput } = await import("../src/format.ts");
    expect(supportsStringInput()).toBe(true);
  });

  it("manual formatter rounds half away from zero", () => {
    const nf = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
    expect(formatDecimalManually(nf, "0.005")).toBe("$0.01");
    expect(formatDecimalManually(nf, "-0.005")).toBe("-$0.01");
    expect(formatDecimalManually(nf, "9.995")).toBe("$10.00");
    expect(formatDecimalManually(nf, "0.004")).toBe(nf.format("0.004" as unknown as number));
  });

  it("returns '' for undefined", () => {
    expect(formatMoney(undefined)).toBe("");
    expect(makeMoneyFormatter()(undefined)).toBe("");
  });

  it("caches Intl.NumberFormat instances", () => {
    const a = getMoneyNumberFormat("usd", { locale: "en-US" });
    const b = getMoneyNumberFormat("USD", { locale: "en-US" });
    expect(a).toBe(b);
    expect(a.nf).toBe(b.nf);
    expect(getMoneyNumberFormat("USD", { locale: "de-DE" }).nf).not.toBe(a.nf);
    expect(getMoneyNumberFormat("USDC", { locale: "en-US" }).suffix).toBe(" USDC");
  });

  it("formatPrice", () => {
    const o = { locale: "en-US" };
    expect(formatPrice(undefined, o)).toBe("");
    expect(formatPrice({ kind: "single", price: usd("10") }, o)).toBe("$10.00");
    expect(formatPrice({ kind: "range", min: usd("10"), max: usd("20") }, o)).toBe("from $10.00");
    expect(formatPrice({ kind: "range", min: usd("10"), max: usd("10.00") }, o)).toBe("$10.00");
    expect(
      formatPrice(
        { kind: "range", min: usd("10"), max: usd("20") },
        { ...o, rangeFormat: (min, max) => `${min} – ${max}` },
      ),
    ).toBe("$10.00 – $20.00");
  });
});
