import { CommerceError } from "./errors.ts";
import { createBoundedCache } from "./internal/shared.ts";
import type { Money, MoneyInput, PriceDisplay } from "./types.ts";

/*
 * Money kernel. Every operation here works on the exact decimal string; nothing
 * converts an amount to a float. There is deliberately no add/subtract/multiply:
 * totals come from the engine, never from the client.
 */

/** @internal Parsed form of a canonical `Money.amount`. */
export interface ParsedDecimal {
  negative: boolean;
  /** Integer digits, no leading zeros (except a lone `"0"`). */
  int: string;
  /** Fraction digits exactly as given (trailing zeros preserved). */
  frac: string;
}

const DECIMAL_INPUT = /^([+-])?(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/;
const CANONICAL = /^(-)?(\d+)(?:\.(\d+))?$/;

const invalid = (message: string, field = "amount"): CommerceError =>
  new CommerceError("invalid-input", message, { field });

const stripLeadingZeros = (s: string): string => s.replace(/^0+(?=\d)/, "") || "0";
const isAllZero = (s: string): boolean => /^0*$/.test(s);

const render = ({ negative, int, frac }: ParsedDecimal): string => {
  const zero = isAllZero(int) && isAllZero(frac);
  return (negative && !zero ? "-" : "") + int + (frac ? "." + frac : "");
};

/**
 * Normalize a decimal string (optionally signed, optionally with exponent) without
 * losing digits. `"1.5e-7"` → `"0.00000015"`, `"1e21"` → `"1000000000000000000000"`.
 */
const normalizeDecimalString = (input: string): ParsedDecimal => {
  const m = DECIMAL_INPUT.exec(input.trim());
  if (!m || (!m[2] && !m[3])) throw invalid(`Invalid decimal amount: ${JSON.stringify(input)}`);
  let int = m[2] ?? "";
  let frac = m[3] ?? "";
  const exp = m[4] ? Number(m[4]) : 0;
  if (!Number.isSafeInteger(exp) || Math.abs(exp) > 1000)
    throw invalid(`Decimal exponent out of range: ${JSON.stringify(input)}`);
  if (exp > 0) {
    const digits = frac.padEnd(exp, "0");
    int += digits.slice(0, exp);
    frac = frac.length > exp ? frac.slice(exp) : "";
  } else if (exp < 0) {
    const shift = -exp;
    const digits = int.padStart(shift, "0");
    frac = digits.slice(digits.length - shift) + frac;
    int = digits.slice(0, digits.length - shift);
  }
  return { negative: m[1] === "-", int: stripLeadingZeros(int || "0"), frac };
};

/** @internal Parse a canonical `Money.amount`. Throws `invalid-input` on malformed amounts. */
export const parseAmount = (amount: string): ParsedDecimal => {
  const m = CANONICAL.exec(amount);
  if (!m) throw invalid(`Malformed money amount: ${JSON.stringify(amount)}`);
  return { negative: m[1] === "-", int: stripLeadingZeros(m[2]!), frac: m[3] ?? "" };
};

const normalizeCurrency = (code: string): string => {
  const c = typeof code === "string" ? code.trim().toUpperCase() : "";
  if (!c) throw invalid("Missing currency code", "currencyCode");
  return c;
};

/**
 * Convert raw engine money to a normalized {@link Money}, losslessly.
 *
 * - `{ decimal: string }` is kept digit-for-digit (`"29.999"` stays `"29.999"`, `"19.90"` keeps its zero).
 * - `{ decimal: number }` uses the shortest round-trip string of the number (`String(n)`),
 *   expanding exponents (`1e-7` → `"0.0000001"`). The value is taken exactly as given, so
 *   `0.1 + 0.2` becomes `"0.30000000000000004"`: adapters must pass the engine-native value,
 *   never a client-side computation.
 * - `{ minor, fractionDigits }` shifts digits with BigInt (`1999`/2 → `"19.99"`,
 *   `1999999`/5 → `"19.99999"`). A `number` minor must be a safe integer.
 *
 * The currency code is upper-cased; `-0` is normalized to `0`.
 */
export function toMoney(input: MoneyInput): Money {
  const currencyCode = normalizeCurrency(input.currencyCode);
  let parsed: ParsedDecimal;
  if ("minor" in input) {
    const { minor, fractionDigits } = input;
    if (!Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 100)
      throw invalid(`Invalid fractionDigits: ${fractionDigits}`, "fractionDigits");
    let big: bigint;
    if (typeof minor === "bigint") big = minor;
    else if (Number.isSafeInteger(minor)) big = BigInt(minor);
    else throw invalid(`Minor-unit amount must be a safe integer, got ${minor}`);
    const negative = big < 0n;
    const digits = (negative ? -big : big).toString().padStart(fractionDigits + 1, "0");
    parsed = {
      negative,
      int: stripLeadingZeros(digits.slice(0, digits.length - fractionDigits)),
      frac: fractionDigits ? digits.slice(digits.length - fractionDigits) : "",
    };
  } else {
    const { decimal } = input;
    if (typeof decimal === "number") {
      if (!Number.isFinite(decimal)) throw invalid(`Non-finite money amount: ${decimal}`);
      parsed = normalizeDecimalString(String(decimal));
    } else if (typeof decimal === "string") {
      parsed = normalizeDecimalString(decimal);
    } else {
      throw invalid(`Invalid decimal amount: ${String(decimal)}`);
    }
  }
  return { amount: render(parsed), currencyCode };
}

const digitsCache = createBoundedCache<string, number>(256);

/**
 * ISO 4217 minor-unit digits for a currency as reported by `Intl` (`USD` → 2,
 * `JPY` → 0, `KWD` → 3). Falls back to 2 for codes `Intl` rejects (e.g. `USDC`).
 */
export function currencyFractionDigits(currencyCode: string): number {
  const code = currencyCode.toUpperCase();
  let digits = digitsCache.get(code);
  if (digits === undefined) {
    try {
      digits = new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions()
        .maximumFractionDigits!;
    } catch {
      digits = 2;
    }
    digitsCache.set(code, digits);
  }
  return digits;
}

const toScaled = (p: ParsedDecimal, scale: number): bigint => {
  const v = BigInt(p.int + p.frac.padEnd(scale, "0"));
  return p.negative ? -v : v;
};

/**
 * Convert to integer minor units. `fractionDigits` defaults to the currency's ISO digits
 * (2 for non-ISO codes). Never rounds: throws `invalid-input` when the amount has non-zero
 * digits beyond `fractionDigits` (e.g. `"29.999"` USD).
 */
export function moneyToMinor(m: Money, fractionDigits?: number): bigint {
  const digits = fractionDigits ?? currencyFractionDigits(m.currencyCode);
  if (!Number.isInteger(digits) || digits < 0 || digits > 100)
    throw invalid(`Invalid fractionDigits: ${digits}`, "fractionDigits");
  const p = parseAmount(m.amount);
  if (p.frac.length > digits && !isAllZero(p.frac.slice(digits)))
    throw invalid(
      `${m.amount} ${m.currencyCode} has more than ${digits} fraction digits; refusing to round`,
    );
  return toScaled({ ...p, frac: p.frac.slice(0, digits) }, digits);
}

const sameCurrency = (a: Money, b: Money): void => {
  if (a.currencyCode.toUpperCase() !== b.currencyCode.toUpperCase())
    throw invalid(`Cannot compare ${a.currencyCode} with ${b.currencyCode}`, "currencyCode");
};

/** Compare two amounts exactly. Throws `invalid-input` when the currencies differ. */
export function compareMoney(a: Money, b: Money): -1 | 0 | 1 {
  sameCurrency(a, b);
  const pa = parseAmount(a.amount);
  const pb = parseAmount(b.amount);
  const scale = Math.max(pa.frac.length, pb.frac.length);
  const x = toScaled(pa, scale);
  const y = toScaled(pb, scale);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** `true` when the amount is zero (`"0"`, `"0.00"`, `"-0"`). */
export function isZeroMoney(m: Money): boolean {
  const p = parseAmount(m.amount);
  return isAllZero(p.int) && isAllZero(p.frac);
}

/**
 * Whole-number savings percentage for a badge, e.g. price `15`, compare-at `20` → `25`.
 * Rounds down so savings are never overstated. Returns `undefined` when either value is
 * missing, currencies differ, compare-at is not above price, or the saving rounds to 0%.
 */
export function discountPercent(price?: Money, compareAt?: Money): number | undefined {
  if (!price || !compareAt) return undefined;
  if (price.currencyCode.toUpperCase() !== compareAt.currencyCode.toUpperCase()) return undefined;
  const pp = parseAmount(price.amount);
  const pc = parseAmount(compareAt.amount);
  const scale = Math.max(pp.frac.length, pc.frac.length);
  const p = toScaled(pp, scale);
  const c = toScaled(pc, scale);
  if (p < 0n || c <= p) return undefined;
  const pct = Number(((c - p) * 100n) / c);
  return pct > 0 ? pct : undefined;
}

const pick = (list: readonly (Money | undefined)[], want: -1 | 1): Money | undefined => {
  let best: Money | undefined;
  for (const m of list) {
    if (!m) continue;
    if (!best || compareMoney(m, best) === want) best = m;
  }
  return best;
};

/** Smallest amount in the list (`undefined` entries skipped). Throws on mixed currencies. */
export const minMoney = (list: readonly (Money | undefined)[]): Money | undefined => pick(list, -1);

/** Largest amount in the list (`undefined` entries skipped). Throws on mixed currencies. */
export const maxMoney = (list: readonly (Money | undefined)[]): Money | undefined => pick(list, 1);

/**
 * Build a {@link PriceDisplay} from variant prices. Variants without a price are skipped.
 * Returns `"single"` when every price is equal (with the highest compare-at, if any),
 * otherwise a `"range"`. Returns `undefined` when no variant has a price.
 */
export function priceDisplayFrom(
  variants: readonly { price?: Money; compareAt?: Money }[],
): PriceDisplay | undefined {
  let min: Money | undefined;
  let max: Money | undefined;
  let compareAtMin: Money | undefined;
  let compareAtMax: Money | undefined;
  for (const v of variants) {
    if (!v.price) continue;
    if (!min || compareMoney(v.price, min) === -1) min = v.price;
    if (!max || compareMoney(v.price, max) === 1) max = v.price;
    if (v.compareAt) {
      if (!compareAtMin || compareMoney(v.compareAt, compareAtMin) === -1)
        compareAtMin = v.compareAt;
      if (!compareAtMax || compareMoney(v.compareAt, compareAtMax) === 1)
        compareAtMax = v.compareAt;
    }
  }
  if (!min || !max) return undefined;
  if (compareMoney(min, max) === 0) {
    return compareAtMax
      ? { kind: "single", price: min, compareAt: compareAtMax }
      : { kind: "single", price: min };
  }
  const display: PriceDisplay = { kind: "range", min, max };
  if (compareAtMin) display.compareAtMin = compareAtMin;
  if (compareAtMax) display.compareAtMax = compareAtMax;
  return display;
}
