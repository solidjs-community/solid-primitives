import {
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  onSettled,
  Show,
  type ParentProps,
} from "solid-js";
import { useLocation, useNavigate } from "@solidjs/router";
import feedUrl from "../generated/changelog-feed.json?url";
import { sidebar } from "../generated/sidebar";
import { FilterSelect } from "./FilterSelect";
import { filterFeed, formatDay, KINDS, type FeedEntry, type Kind } from "../lib/changelog";

const CHANGES_PER_PAGE = 30;

const categories = sidebar.map(group => ({
  title: group.title as string,
  packages: group.items.map(item => ({ name: item.link.slice(1), title: item.title as string })),
}));
const allPackages = categories
  .flatMap(category => category.packages)
  .sort((a, b) => a.title.localeCompare(b.title));

const categoryOptions = [
  { value: "", label: "All categories" },
  ...categories.map(({ title }) => ({ value: title, label: title })),
];

type Filters = { kinds: Kind[]; category: string; package: string; page: number };

function parseFilters(search: string): Filters {
  const params = new URLSearchParams(search);
  const types = (params.get("type") ?? "").split(",");
  const category = params.get("category") ?? "";
  const name = params.get("package") ?? "";
  return {
    kinds: KINDS.filter(kind => types.includes(kind)),
    category: categories.some(c => c.title === category) ? category : "",
    package: allPackages.some(p => p.name === name) ? name : "",
    page: Math.max(1, Math.floor(Number(params.get("page"))) || 1),
  };
}

function filtersHref(filters: Filters): string {
  const params = new URLSearchParams();
  if (filters.kinds.length > 0) params.set("type", filters.kinds.join(","));
  if (filters.category) params.set("category", filters.category);
  if (filters.package) params.set("package", filters.package);
  if (filters.page > 1) params.set("page", String(filters.page));
  // Commas are fine in a query, and easier to read.
  const query = params.toString().replaceAll("%2C", ",");
  return `/changelog${query ? `?${query}` : ""}`;
}

const isFiltering = (filters: Filters) =>
  filters.kinds.length > 0 || filters.category !== "" || filters.package !== "";

/** Every change since the first release, so only loaded once a filter is used. */
let feed: Promise<FeedEntry[]> | undefined;
async function fetchFeed(): Promise<FeedEntry[]> {
  const response = await fetch(feedUrl);
  if (!response.ok) throw new Error(`Couldn't load the changelog: ${response.status}`);
  return response.json();
}
const loadFeed = () =>
  (feed ??= fetchFeed().catch(error => {
    feed = undefined;
    throw error;
  }));

/**
 * Filters for the changelog feed, kept in the URL (`/changelog?type=major&package=map`).
 * The children are the prerendered, unfiltered page. It stays when no filter is set, and is
 * replaced with matches from all pages otherwise.
 */
export function ChangelogFeed(props: ParentProps) {
  const location = useLocation();
  const navigate = useNavigate();

  // The page is prerendered without a query, so hydrate that first.
  const [hydrated, setHydrated] = createSignal(false);
  onSettled(() => {
    setHydrated(true);
  });
  const filters = createMemo(() => parseFilters(hydrated() ? location.search : ""));
  const filtering = () => isFiltering(filters());
  const update = (change: Partial<Filters>) =>
    navigate(filtersHref({ ...filters(), page: 1, ...change }), { scroll: false });

  const packageOptions = createMemo(() => {
    const category = categories.find(c => c.title === filters().category);
    return [
      { value: "", label: "All packages" },
      ...(category?.packages ?? allPackages).map(p => ({ value: p.name, label: p.title })),
    ];
  });

  const toggleKind = (kind: Kind) => {
    const { kinds } = filters();
    update({ kinds: KINDS.filter(k => (k === kind) !== kinds.includes(k)) });
  };
  const selectCategory = (title: string) => {
    const category = categories.find(c => c.title === title);
    const keepsPackage = !category || category.packages.some(p => p.name === filters().package);
    update({ category: title, package: keepsPackage ? filters().package : "" });
  };

  return (
    <>
      <div class="cl-filters" role="group" aria-label="Filter releases">
        <div class="cl-filter-kinds" role="group" aria-label="Type">
          <For each={KINDS}>
            {kind => (
              <button
                type="button"
                aria-pressed={filters().kinds.includes(kind) ? "true" : "false"}
                onClick={() => toggleKind(kind)}
              >
                {kind}
              </button>
            )}
          </For>
        </div>
        <FilterSelect
          label="Category"
          options={categoryOptions}
          value={filters().category}
          onChange={selectCategory}
        />
        <FilterSelect
          label="Package"
          options={packageOptions()}
          value={filters().package}
          onChange={name => update({ package: name })}
        />
        <Show when={filtering()}>
          <button
            type="button"
            class="cl-filter-clear"
            onClick={() => update({ kinds: [], category: "", package: "" })}
          >
            Clear
          </button>
        </Show>
      </div>
      <Show when={filtering()}>
        <Errored
          fallback={(_error, reset) => (
            <p class="cl-status" role="alert">
              Couldn't load the releases.{" "}
              <button type="button" onClick={reset}>
                Try again
              </button>
            </p>
          )}
        >
          <Loading fallback={<p class="cl-status">Loading releases…</p>}>
            <FilteredFeed filters={filters()} />
          </Loading>
        </Errored>
      </Show>
      <div hidden={filtering()}>{props.children}</div>
    </>
  );
}

function FilteredFeed(props: { filters: Filters }) {
  const entries = createMemo(() => loadFeed());
  const matches = createMemo(() => {
    const { kinds, category, package: name } = props.filters;
    const inCategory = categories.find(c => c.title === category)?.packages.map(p => p.name);
    const names = name ? [name] : inCategory;
    return filterFeed(entries(), { kinds, packages: names ? new Set(names) : null });
  });
  const pageCount = () => Math.max(1, Math.ceil(matches().length / CHANGES_PER_PAGE));
  const page = () => Math.min(props.filters.page, pageCount());
  const days = createMemo(() => {
    const start = (page() - 1) * CHANGES_PER_PAGE;
    const shown = matches().slice(start, start + CHANGES_PER_PAGE);
    return [...Map.groupBy(shown, entry => entry.date)];
  });

  return (
    <div class="cl-results">
      <p class="cl-status" role="status">
        {matches().length === 0
          ? "No releases match these filters."
          : `${matches().length} ${matches().length === 1 ? "change" : "changes"}`}
      </p>
      <For each={days()}>
        {([date, changes]) => (
          <section>
            <h2>{formatDay(date)}</h2>
            <ul>
              <For each={changes}>
                {change => (
                  <li>
                    <Show when={change.kind}>
                      {kind => <span class={["cl-kind", `cl-${kind()}`]}>{kind()}</span>}
                    </Show>{" "}
                    <strong>
                      <For each={change.releases}>
                        {([name, version], index) => (
                          <>
                            {index() > 0 ? ", " : ""}
                            <a href={`/changelog/${name}#v${version}`}>
                              {name} {version}
                            </a>
                          </>
                        )}
                      </For>
                    </strong>{" "}
                    — <span innerHTML={change.html} />
                  </li>
                )}
              </For>
            </ul>
          </section>
        )}
      </For>
      <Show when={pageCount() > 1}>
        <nav class="cl-pager" aria-label="Changelog pages">
          <Show when={page() > 1}>
            <a rel="prev" href={filtersHref({ ...props.filters, page: page() - 1 })}>
              ← Newer
            </a>
          </Show>
          <span>
            Page {page()} of {pageCount()}
          </span>
          <Show when={page() < pageCount()}>
            <a rel="next" href={filtersHref({ ...props.filters, page: page() + 1 })}>
              Older →
            </a>
          </Show>
        </nav>
      </Show>
    </div>
  );
}
