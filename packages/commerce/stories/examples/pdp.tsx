import { createSignal, For, Loading, Show } from "solid-js";
import {
  createMoneyFormat,
  createProduct,
  createVariantSelection,
  discountPercent,
  useCart,
} from "@solid-primitives/commerce";
import { Alert, Badge, Button, Card, Container, Label } from "../../../../.storybook/ui/index.js";
import { Chips, DemoStore, demoAdapter } from "./shared.tsx";

function ProductPage() {
  const cart = useCart();
  const fmt = createMoneyFormat();
  const product = createProduct(() => ({ slug: "classic-tee" }));
  // Starts on the first available variant; options that lead to a sold-out
  // combination are flagged, not hidden.
  const selection = createVariantSelection(product);
  const [message, setMessage] = createSignal<string>();

  const addToCart = () => {
    const variant = selection.variant();
    if (!variant) return;
    setMessage(undefined);
    cart
      .add(
        { merchandiseId: variant.id, quantity: 1 },
        { title: product()?.title, variantTitle: variant.title },
      )
      .then(() => setMessage(`Added ${variant.title}. Cart has ${cart.count()} item(s).`))
      .catch(e => setMessage(String(e?.message ?? e)));
  };

  return (
    <Container width={420}>
      <Loading fallback={<Card>Loading product…</Card>}>
        <Show when={product()} fallback={<Alert variant="error">Product not found.</Alert>}>
          {p => (
            <Card>
              <h3 style={{ margin: 0 }}>{p().title}</h3>
              <p>{p().description?.value}</p>
              <div style={{ display: "flex", gap: "0.5rem", "align-items": "baseline" }}>
                <strong>{fmt(selection.price())}</strong>
                <Show when={selection.variant()?.compareAt}>
                  {compareAt => (
                    <>
                      <s>{fmt(compareAt())}</s>
                      <Badge variant="success">
                        −{discountPercent(selection.price(), compareAt())}%
                      </Badge>
                    </>
                  )}
                </Show>
              </div>

              <For each={selection.options()}>
                {option => (
                  <div style={{ "margin-top": "0.75rem" }}>
                    <Label>{`${option.name}: ${selection.selected()[option.name] ?? "choose"}`}</Label>
                    <Chips
                      items={option.values.map(v => ({
                        key: v.value.label,
                        label: v.value.label,
                        selected: v.selected,
                        disabled: !v.available,
                      }))}
                      onSelect={value => selection.select(option.name, value)}
                    />
                  </div>
                )}
              </For>

              <div style={{ "margin-top": "1rem" }}>
                <Button disabled={!selection.canAddToCart()} onClick={addToCart}>
                  {selection.availability()?.forSale === false ? "Sold out" : "Add to cart"}
                </Button>
              </div>
            </Card>
          )}
        </Show>
      </Loading>
      <Show when={message()}>{m => <p role="status">{m()}</p>}</Show>
    </Container>
  );
}

export function ProductDetail() {
  return (
    <DemoStore adapter={demoAdapter()}>
      <ProductPage />
    </DemoStore>
  );
}
