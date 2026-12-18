import type { Accessor } from "solid-js";
import { isServer } from "@solidjs/web";
import { access, type MaybeAccessor } from "@solid-primitives/utils";
import { useCommerce } from "./context.ts";
import { makeMoneyFormatter, type MoneyFormatOptions } from "./format.ts";
import type { Market, Money } from "./types.ts";

/** Fallback locale when there is no market language (and no `navigator` on the server). */
const DEFAULT_LOCALE = "en-US";

/**
 * Locale for a market: its `language`, with the market's `country` appended when the language
 * has no region of its own (`"fr"` + `"CA"` → `"fr-CA"`). `undefined` without a language.
 */
function marketLocale(m: Market | undefined): string | undefined {
  const lang = m?.language;
  if (!lang) return undefined;
  if (lang.includes("-") || !m!.country) return lang;
  return `${lang}-${m!.country.toUpperCase()}`;
}

/** The runtime locale: `navigator.language` in the browser, `"en-US"` on the server. */
function runtimeLocale(): string {
  if (isServer || typeof navigator === "undefined") return DEFAULT_LOCALE;
  return navigator.language || DEFAULT_LOCALE;
}

/**
 * A reactive money formatter: `(m?: Money) => string`, `""` for `undefined`.
 *
 * The locale is, in order: `options.locale`, the current market's language (from the nearest
 * `<CommerceProvider>`), then `navigator.language` (`"en-US"` on the server). It owns no
 * signals: each call reads the market and the options, so calling it in JSX or a memo tracks
 * both. Formatting goes through {@link makeMoneyFormatter} (exact decimal strings, cached
 * `Intl.NumberFormat`).
 *
 * The `navigator` fallback can differ from the server's, so a server-rendered app should set a
 * market `language` or pass `locale`.
 *
 * ```ts
 * const fmt = createMoneyFormat();
 * <span>{fmt(line.cost.total)}</span>
 *
 * const compact = createMoneyFormat(() => ({ trimZeros: true, currencyDisplay: "narrowSymbol" }));
 * ```
 */
export function createMoneyFormat(
  options?: MaybeAccessor<MoneyFormatOptions>,
): (m?: Money) => string {
  let market: Accessor<Market> | undefined;
  try {
    market = useCommerce().market;
  } catch {
    market = undefined;
  }
  return m => {
    if (!m) return "";
    const o = (options === undefined ? {} : access(options)) ?? {};
    const locale = o.locale ?? marketLocale(market?.()) ?? runtimeLocale();
    return makeMoneyFormatter({ ...o, locale })(m);
  };
}
