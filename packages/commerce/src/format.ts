import { createBoundedCache } from "./internal/shared.ts";
import { parseAmount } from "./money.ts";
import type { Money, PriceDisplay } from "./types.ts";

/** Options for {@link makeMoneyFormatter} / {@link formatMoney}. */
export interface MoneyFormatOptions {
  /** BCP 47 locale(s). Defaults to the runtime locale. */
  locale?: string | readonly string[];
  /** `Intl` currency display. Default `"symbol"`. */
  currencyDisplay?: "symbol" | "narrowSymbol" | "code" | "name";
  /** Drop the fraction when it is all zeros: `$19.00` → `$19`, `$19.50` stays. */
  trimZeros?: boolean;
  /** Defaults to the currency's ISO digits (2 for non-ISO codes). */
  minimumFractionDigits?: number;
  /** Defaults to the currency's ISO digits (2 for non-ISO codes). Extra digits are rounded half-away-from-zero for display only. */
  maximumFractionDigits?: number;
}

/** Options for {@link formatPrice}. */
export interface PriceFormatOptions extends MoneyFormatOptions {
  /** Render a price range. Default: `` (min) => `from ${min}` ``. */
  rangeFormat?: (
    min: string,
    max: string,
    display: Extract<PriceDisplay, { kind: "range" }>,
  ) => string;
}

type FormatterEntry = { nf: Intl.NumberFormat; suffix?: string };

const nfCache = createBoundedCache<string, FormatterEntry>(256);

/**
 * @internal Cached `Intl.NumberFormat` for a currency. Non-ISO codes (which `Intl`
 * rejects with a `RangeError`) get a decimal formatter plus a `" CODE"` suffix.
 */
export function getMoneyNumberFormat(
  currencyCode: string,
  options: Omit<MoneyFormatOptions, "trimZeros"> = {},
): FormatterEntry {
  const currency = currencyCode.toUpperCase();
  const {
    locale,
    currencyDisplay = "symbol",
    minimumFractionDigits,
    maximumFractionDigits,
  } = options;
  const key = JSON.stringify([
    locale ?? null,
    currency,
    currencyDisplay,
    minimumFractionDigits ?? null,
    maximumFractionDigits ?? null,
  ]);
  let entry = nfCache.get(key);
  if (!entry) {
    const locales = locale as string | string[] | undefined;
    const digits: Intl.NumberFormatOptions = {};
    if (minimumFractionDigits !== undefined) digits.minimumFractionDigits = minimumFractionDigits;
    if (maximumFractionDigits !== undefined) digits.maximumFractionDigits = maximumFractionDigits;
    try {
      entry = {
        nf: new Intl.NumberFormat(locales, {
          style: "currency",
          currency,
          currencyDisplay,
          ...digits,
        }),
      };
    } catch (e) {
      if (!(e instanceof RangeError)) throw e;
      // Non-ISO code (e.g. USDC): "19.00 USDC".
      const min = minimumFractionDigits ?? Math.min(2, maximumFractionDigits ?? 2);
      entry = {
        nf: new Intl.NumberFormat(locales, {
          style: "decimal",
          minimumFractionDigits: min,
          maximumFractionDigits: Math.max(min, maximumFractionDigits ?? 2),
        }),
        suffix: " " + currency,
      };
    }
    nfCache.set(key, entry);
  }
  return entry;
}

let stringInputSupported: boolean | undefined;

/** @internal Feature probe: does `Intl.NumberFormat#format` accept exact decimal strings (NumberFormat v3)? */
export function supportsStringInput(): boolean {
  if (stringInputSupported === undefined) {
    try {
      const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1, useGrouping: false });
      stringInputSupported =
        nf.format("12345678901234567890.1" as unknown as number) === "12345678901234567890.1";
    } catch {
      stringInputSupported = false;
    }
  }
  return stringInputSupported;
}

/** @internal Test hook: force (`true`/`false`) or reset (`undefined`) the string-input probe. */
export function _setStringInputSupport(value: boolean | undefined): void {
  stringInputSupported = value;
}

/**
 * Round a canonical amount to `max` fraction digits (half away from zero, matching
 * `Intl`'s default `halfExpand`) and drop trailing zeros down to `min`.
 */
const roundAmount = (amount: string, min: number, max: number) => {
  const p = parseAmount(amount);
  let int = p.int;
  let frac = p.frac;
  if (frac.length > max) {
    const roundUp = frac.charCodeAt(max) >= 53; /* "5" */
    let scaled = BigInt(int + frac.slice(0, max));
    if (roundUp) scaled += 1n;
    const s = scaled.toString().padStart(max + 1, "0");
    int = s.slice(0, s.length - max);
    frac = max ? s.slice(s.length - max) : "";
  }
  frac = frac.padEnd(min, "0");
  while (frac.length > min && frac.endsWith("0")) frac = frac.slice(0, -1);
  return { negative: p.negative, int, frac };
};

const sampleCache = createBoundedCache<string, Intl.NumberFormat>(256);

/** Linear thousands grouping for arbitrary-precision integer strings (avoids polynomial regex). */
function groupThousands(int: string, sep: string): string {
  if (!sep || int.length <= 3) return int;
  let out = "";
  const first = int.length % 3 || 3;
  out += int.slice(0, first);
  for (let i = first; i < int.length; i += 3) out += sep + int.slice(i, i + 3);
  return out;
}

/**
 * @internal BigInt-based formatter for runtimes without NumberFormat v3 string input.
 * Rounds the decimal string itself, then borrows symbols/layout from `formatToParts` of a
 * sample with the same sign and integer part. Integer parts beyond `Number.MAX_SAFE_INTEGER`
 * are regrouped manually in groups of three.
 */
export function formatDecimalManually(nf: Intl.NumberFormat, amount: string): string {
  const resolved = nf.resolvedOptions();
  const { negative, int, frac } = roundAmount(
    amount,
    resolved.minimumFractionDigits ?? 0,
    resolved.maximumFractionDigits ?? 0,
  );
  const key = JSON.stringify([resolved, frac.length]);
  let sample = sampleCache.get(key);
  if (!sample) {
    const { locale, ...rest } = resolved as Intl.ResolvedNumberFormatOptions & {
      roundingIncrement?: number;
    };
    delete (rest as { roundingIncrement?: number }).roundingIncrement;
    sample = new Intl.NumberFormat(locale, {
      ...(rest as Intl.NumberFormatOptions),
      minimumFractionDigits: frac.length,
      maximumFractionDigits: frac.length,
    });
    sampleCache.set(key, sample);
  }
  const intNum = Number(int);
  const safe = Number.isSafeInteger(intNum);
  const parts = sample.formatToParts(negative ? -(safe ? intNum : 1) : safe ? intNum : 1);
  const group = safe
    ? ""
    : (sample.formatToParts(1234567).find(p => p.type === "group")?.value ?? ",");
  let out = "";
  let intDone = false;
  for (const part of parts) {
    if (part.type === "integer" || part.type === "group") {
      if (safe) out += part.value;
      else if (!intDone) {
        out += groupThousands(int, group);
        intDone = true;
      }
    } else if (part.type === "fraction") out += frac;
    else out += part.value;
  }
  return out;
}

const formatWith = (entry: FormatterEntry, amount: string): string =>
  (supportsStringInput()
    ? entry.nf.format(amount as unknown as number)
    : formatDecimalManually(entry.nf, amount)) + (entry.suffix ?? "");

const formatSingle = (
  m: Money | undefined,
  nfOptions: Omit<MoneyFormatOptions, "trimZeros">,
  trimZeros: boolean | undefined,
  trimmedOptions?: Omit<MoneyFormatOptions, "trimZeros">,
): string => {
  if (!m) return "";
  const entry = getMoneyNumberFormat(m.currencyCode, nfOptions);
  if (trimZeros) {
    const max = entry.nf.resolvedOptions().maximumFractionDigits ?? 0;
    const rounded = roundAmount(m.amount, 0, max);
    if (!rounded.frac) {
      const trimmed = trimmedOptions ?? {
        ...nfOptions,
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      };
      return formatWith(getMoneyNumberFormat(m.currencyCode, trimmed), m.amount);
    }
  }
  return formatWith(entry, m.amount);
};

/**
 * Create a money formatter. The returned function formats the exact decimal string
 * (never a float) through a cached `Intl.NumberFormat` and returns `""` for `undefined`.
 *
 * ```ts
 * const fmt = makeMoneyFormatter({ locale: "en-US" });
 * fmt({ amount: "19.99", currencyCode: "USD" }); // "$19.99"
 * fmt({ amount: "19", currencyCode: "USDC" });   // "19.00 USDC"
 * ```
 */
export function makeMoneyFormatter(options: MoneyFormatOptions = {}): (m?: Money) => string {
  const { trimZeros, ...nfOptions } = options;
  const trimmed = trimZeros
    ? { ...nfOptions, minimumFractionDigits: 0, maximumFractionDigits: 0 }
    : undefined;
  return m => formatSingle(m, nfOptions, trimZeros, trimmed);
}

/** Format a single {@link Money}; `""` for `undefined`. See {@link makeMoneyFormatter}. */
export function formatMoney(m: Money | undefined, options: MoneyFormatOptions = {}): string {
  const { trimZeros, ...nfOptions } = options;
  return formatSingle(m, nfOptions, trimZeros);
}

/**
 * Format a {@link PriceDisplay}: a single price, or a range (`"from $10.00"` by default,
 * customizable with `rangeFormat`). A range whose bounds render identically is shown as one price.
 * Compare-at prices are not included; format them separately.
 */
export function formatPrice(
  display: PriceDisplay | undefined,
  options: PriceFormatOptions = {},
): string {
  if (!display) return "";
  const { rangeFormat, ...rest } = options;
  const fmt = makeMoneyFormatter(rest);
  if (display.kind === "single") return fmt(display.price);
  const min = fmt(display.min);
  const max = fmt(display.max);
  if (min === max) return min;
  return rangeFormat ? rangeFormat(min, max, display) : `from ${min}`;
}
