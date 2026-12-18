import type { Market, MarketOption } from "../../types.ts";

/** The subset of a Medusa v2 `StoreRegion` the adapter reads (`GET /store/regions?fields=*countries`). */
export interface MedusaRegion {
  id: string;
  name: string;
  currency_code: string;
  automatic_taxes?: boolean;
  countries?: {
    id?: string;
    iso_2: string;
    iso_3?: string;
    name?: string;
    display_name?: string;
  }[];
}

/** Picks a region id for a market. Return `undefined` to let Medusa use the store default. */
export type RegionForMarket = (
  market: Market,
  regions: readonly MedusaRegion[],
) => string | undefined;

/**
 * Default market → region mapping:
 * 1. `market.channel` when it names a known region (the channel *is* the region id);
 * 2. the region whose countries include `market.country`;
 * 3. the first region with `market.currencyCode`.
 */
export const defaultRegionForMarket: RegionForMarket = (market, regions) => {
  if (market.channel) {
    const byId = regions.find(r => r.id === market.channel);
    if (byId) return byId.id;
  }
  if (market.country) {
    const iso = market.country.toLowerCase();
    const byCountry = regions.find(r => r.countries?.some(c => c.iso_2.toLowerCase() === iso));
    if (byCountry) return byCountry.id;
  }
  if (market.currencyCode) {
    const cur = market.currencyCode.toLowerCase();
    const byCurrency = regions.find(r => r.currency_code.toLowerCase() === cur);
    if (byCurrency) return byCurrency.id;
  }
  return undefined;
};

/** One {@link MarketOption} per region × country (`channel` = region id). Regions without countries yield one option. */
export function regionsToMarketOptions(regions: readonly MedusaRegion[]): MarketOption[] {
  const out: MarketOption[] = [];
  for (const r of regions) {
    const code = r.currency_code.toUpperCase();
    const currency = { code };
    if (!r.countries?.length) {
      out.push({
        id: r.id,
        label: `${r.name} (${code})`,
        market: { currencyCode: code, channel: r.id },
        currency,
      });
      continue;
    }
    for (const c of r.countries) {
      const country = c.iso_2.toUpperCase();
      out.push({
        id: `${r.id}:${country}`,
        label: `${c.display_name ?? c.name ?? country} (${code})`,
        market: { country, currencyCode: code, channel: r.id },
        currency: { code },
      });
    }
  }
  return out;
}

/**
 * Cached region list + market resolution. A failed fetch is not cached.
 * @internal
 */
export interface RegionCache {
  list(signal?: AbortSignal): Promise<MedusaRegion[]>;
  resolve(market: Market, signal?: AbortSignal): Promise<string | undefined>;
  find(id: string, signal?: AbortSignal): Promise<MedusaRegion | undefined>;
}

/** @internal */
export function makeRegionCache(
  load: (signal?: AbortSignal) => Promise<MedusaRegion[]>,
  pick: RegionForMarket = defaultRegionForMarket,
): RegionCache {
  let cached: Promise<MedusaRegion[]> | undefined;
  const list = (signal?: AbortSignal) => {
    if (!cached) {
      const p = load(signal);
      cached = p;
      p.catch(() => {
        if (cached === p) cached = undefined;
      });
    }
    return cached;
  };
  return {
    list,
    async resolve(market, signal) {
      // With the default picker, a market without country/currency needs no lookup:
      // the channel (if any) is the region id. Custom pickers always get the list.
      if (pick === defaultRegionForMarket && !market.country && !market.currencyCode)
        return market.channel;
      return pick(market, await list(signal));
    },
    async find(id, signal) {
      return (await list(signal)).find(r => r.id === id);
    },
  };
}
