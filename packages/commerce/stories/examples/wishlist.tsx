import { For, Loading } from "solid-js";
import { createWishlist, formatPrice, priceDisplayFrom } from "@solid-primitives/commerce";
import { sampleProducts } from "@solid-primitives/commerce/testing";
import { Button, Card, Container, StatRow } from "../../../../.storybook/ui/index.js";
import { DemoStore, ProductTile, demoAdapter, grid } from "./shared.tsx";

function Hearts() {
  // "local" keeps the list in localStorage for anonymous shoppers. With the default
  // "auto", a logged-in customer on an engine with a wishlist uses the engine's list,
  // and the anonymous list is merged into it once on login.
  const wishlist = createWishlist({ backend: "local", key: "commerce-story-wishlist" });

  return (
    <Container width={560}>
      <Loading fallback={<Card>Loading…</Card>}>
        <Card>
          <StatRow label="Saved" value={wishlist.count()} />
        </Card>
        <div style={grid}>
          <For each={sampleProducts.slice(0, 4)}>
            {product => (
              <ProductTile
                title={product.title}
                image={product.image?.url}
                price={formatPrice(priceDisplayFrom(product.variants), { locale: "en-US" })}
                action={
                  <Button
                    variant={wishlist.has(product.id) ? "primary" : "outline"}
                    aria-pressed={wishlist.has(product.id)}
                    onClick={() => void wishlist.toggle(product.id)}
                  >
                    {wishlist.has(product.id) ? "♥ Saved" : "♡ Save"}
                  </Button>
                }
              />
            )}
          </For>
        </div>
      </Loading>
      <small>Saved items survive a reload (localStorage).</small>
    </Container>
  );
}

export function Wishlist() {
  return (
    <DemoStore adapter={demoAdapter()}>
      <Hearts />
    </DemoStore>
  );
}
