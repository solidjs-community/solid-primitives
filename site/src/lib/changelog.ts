export const KINDS = ["major", "minor", "patch"] as const;
export type Kind = (typeof KINDS)[number];

/** One line of the changelog feed. Written to src/generated/changelog-feed.json at build time. */
export type FeedEntry = {
  /** ISO day */
  date: string;
  /** null for releases from before changesets */
  kind: Kind | null;
  releases: [name: string, version: string][];
  html: string;
};

export type FeedFilter = {
  kinds: readonly Kind[];
  /** Only releases of these packages; null for all. */
  packages: ReadonlySet<string> | null;
};

/** The matching entries, each with only its matching releases. */
export function filterFeed(entries: readonly FeedEntry[], filter: FeedFilter): FeedEntry[] {
  const { kinds, packages } = filter;
  return entries.flatMap(entry => {
    if (kinds.length > 0 && !(entry.kind && kinds.includes(entry.kind))) return [];
    if (!packages) return [entry];
    const releases = entry.releases.filter(([name]) => packages.has(name));
    return releases.length > 0 ? [{ ...entry, releases }] : [];
  });
}

const dayFormatter = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
export const formatDay = (day: string): string => dayFormatter.format(new Date(`${day}T00:00:00Z`));
