import { createSignal, For, isPending, Loading, Show } from "solid-js";
import { createCatalog, formatPrice } from "@solid-primitives/commerce";
import {
  Button,
  ButtonRow,
  Card,
  Container,
  Label,
  TextField,
} from "../../../../.storybook/ui/index.js";
import { Chips, DemoStore, Pending, ProductTile, demoAdapter, grid } from "./shared.tsx";

const COLLECTIONS = ["all", "apparel", "accessories"];

function Listing() {
  const [collection, setCollection] = createSignal("all");
  // The base query is reactive; filters, sort, term and cursor live inside the catalog.
  // Pass `searchParams: true` to mirror them into the URL instead.
  const catalog = createCatalog(() => ({ collection: collection() }), { pageSize: 3 });
  const [term, setTerm] = createSignal("");

  return (
    <Container width={560}>
      <Chips
        items={COLLECTIONS.map(c => ({ key: c, label: c, selected: collection() === c }))}
        onSelect={setCollection}
      />
      <div style={{ display: "flex", gap: "0.5rem", "align-items": "end" }}>
        <TextField label="Search" value={term()} onChange={setTerm} placeholder="tee, cap…" />
        <Button variant="outline" onClick={() => catalog.setTerm(term() || undefined)}>
          Search
        </Button>
      </div>

      <Loading fallback={<Card>Loading products…</Card>}>
        <div>
          <Label>Sort</Label>
          <Chips
            items={catalog.sorts().map(s => ({
              key: s.id,
              label: s.label,
              selected: (catalog.query().sort ?? "relevance") === s.id,
            }))}
            onSelect={catalog.setSort}
          />
        </div>

        {/* Facet values carry opaque tokens; toggling one resets pagination. */}
        <For each={catalog.facets()}>
          {facet => (
            <div>
              <Label>{facet.label}</Label>
              <Chips
                items={facet.values.map(v => ({
                  key: v.token,
                  label: v.count === undefined ? v.label : `${v.label} (${v.count})`,
                  selected: v.selected,
                }))}
                onSelect={catalog.toggleFilter}
              />
            </div>
          )}
        </For>

        {/* Keep showing the previous page, dimmed, while the next one loads. */}
        <Pending when={isPending(() => catalog.items())}>
          <Show when={catalog.items().length} fallback={<p>No products match.</p>}>
            <div style={grid}>
              <For each={catalog.items()}>
                {item => (
                  <ProductTile
                    title={item.title}
                    image={item.image?.url}
                    price={formatPrice(item.price, { locale: "en-US" })}
                    soldOut={item.availableForSale === false}
                  />
                )}
              </For>
            </div>
          </Show>
        </Pending>

        <ButtonRow>
          <Button
            variant="outline"
            disabled={!catalog.pageInfo()?.prev}
            onClick={() => catalog.prev()}
          >
            ← Prev
          </Button>
          <Button
            variant="outline"
            disabled={!catalog.pageInfo()?.next}
            onClick={() => catalog.next()}
          >
            Next →
          </Button>
          <Button variant="ghost" onClick={() => catalog.reset()}>
            Reset
          </Button>
        </ButtonRow>
        <small>
          {catalog.pageInfo()?.total ?? "?"} products · filters:{" "}
          {catalog.query().filters?.join(", ") || "none"}
        </small>
      </Loading>
    </Container>
  );
}

export function ListingWithFacets() {
  return (
    <DemoStore adapter={demoAdapter()}>
      <Listing />
    </DemoStore>
  );
}
