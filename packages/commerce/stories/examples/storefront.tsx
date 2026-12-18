import { createSignal, For, isPending, Loading, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  createCatalog,
  createMoneyFormat,
  createProduct,
  createVariantSelection,
  formatPrice,
  useCart,
  useCommerce,
  type CheckoutHandoff,
} from "@solid-primitives/commerce";
import {
  Alert,
  Badge,
  Button,
  ButtonRow,
  Card,
  Container,
  Label,
  Separator,
  StatRow,
} from "../../../../.storybook/ui/index.js";
import { Chips, Pending, ProductTile, grid } from "./shared.tsx";

/**
 * A small engine-agnostic storefront: listing → product → cart → checkout handoff.
 * The Shopify and Medusa stories render this same component; only the adapter differs.
 */
export function Storefront(props: { locale?: string }): JSX.Element {
  const commerce = useCommerce();
  const [slug, setSlug] = createSignal<string>();

  return (
    <Container minWidth={640}>
      <small>
        Engine: <Badge variant="info">{commerce.adapter.name}</Badge> · checkout handoff:{" "}
        <code>{commerce.capabilities.cart.checkout}</code>
      </small>
      <div style={{ display: "grid", "grid-template-columns": "1fr 260px", gap: "1rem" }}>
        <Show when={slug()} fallback={<Listing locale={props.locale} onOpen={setSlug} />}>
          {s => <Detail slug={s()} onBack={() => setSlug(undefined)} />}
        </Show>
        <MiniCart />
      </div>
    </Container>
  );
}

function Listing(props: { locale?: string; onOpen: (slug: string) => void }) {
  const catalog = createCatalog(() => ({}), { pageSize: 6 });
  return (
    <Loading fallback={<Card>Loading products…</Card>}>
      <Pending when={isPending(() => catalog.items())}>
        <div style={grid}>
          <For each={catalog.items()}>
            {item => (
              <ProductTile
                title={item.title}
                image={item.image?.url}
                price={formatPrice(item.price, { locale: props.locale })}
                soldOut={item.availableForSale === false}
                action={
                  <Button
                    variant="outline"
                    disabled={!item.slug}
                    onClick={() => item.slug && props.onOpen(item.slug)}
                  >
                    View
                  </Button>
                }
              />
            )}
          </For>
        </div>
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
      </ButtonRow>
    </Loading>
  );
}

function Detail(props: { slug: string; onBack: () => void }) {
  const cart = useCart();
  const fmt = createMoneyFormat();
  const product = createProduct(() => ({ slug: props.slug }));
  const selection = createVariantSelection(product);
  const [error, setError] = createSignal<string>();

  const add = () => {
    const variant = selection.variant();
    if (!variant) return;
    setError(undefined);
    cart
      .add(
        { merchandiseId: variant.id, quantity: 1 },
        { title: product()?.title, variantTitle: variant.title },
      )
      .catch(e => setError(String(e?.message ?? e)));
  };

  return (
    <div>
      <Button variant="ghost" onClick={props.onBack}>
        ← All products
      </Button>
      <Loading fallback={<Card>Loading product…</Card>}>
        <Show when={product()} fallback={<Alert variant="error">Product not found.</Alert>}>
          {p => (
            <Card>
              <Show when={selection.variant()?.image?.url ?? p().image?.url}>
                {src => (
                  <img src={src()} alt="" style={{ width: "160px", "border-radius": "6px" }} />
                )}
              </Show>
              <h3 style={{ margin: "0.5rem 0" }}>{p().title}</h3>
              <strong>{fmt(selection.price()) || "—"}</strong>
              <For each={selection.options()}>
                {option => (
                  <div style={{ "margin-top": "0.6rem" }}>
                    <Label>{option.name}</Label>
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
              <div style={{ "margin-top": "0.8rem" }}>
                <Button disabled={!selection.canAddToCart()} onClick={add}>
                  Add to cart
                </Button>
              </div>
              <Show when={error()}>{e => <Alert variant="error">{e()}</Alert>}</Show>
            </Card>
          )}
        </Show>
      </Loading>
    </div>
  );
}

function MiniCart() {
  const cart = useCart();
  const fmt = createMoneyFormat();
  const [handoff, setHandoff] = createSignal<CheckoutHandoff>();
  return (
    <Loading fallback={<Card>Loading cart…</Card>}>
      <Card>
        <StatRow label="Cart" value={`${cart.count()} item(s)`} />
        <Separator />
        <For each={cart.lines} fallback={<small>Empty</small>}>
          {line => (
            <div
              style={{
                display: "flex",
                gap: "0.4rem",
                "align-items": "center",
                "font-size": "0.8rem",
              }}
            >
              <span style={{ flex: 1 }}>
                {line.title} <small>{line.variantTitle}</small>
              </span>
              <Button
                variant="ghost"
                aria-label="Decrease"
                onClick={() => void cart.updateQuantity(line.id, line.quantity - 1).catch(() => {})}
              >
                −
              </Button>
              <span>{line.quantity}</span>
              <Button
                variant="ghost"
                aria-label="Increase"
                onClick={() => void cart.updateQuantity(line.id, line.quantity + 1).catch(() => {})}
              >
                +
              </Button>
            </div>
          )}
        </For>
        <Separator />
        <Pending when={cart.isCostPending()}>
          <StatRow label="Total" value={fmt(cart.totals()?.total) || "—"} />
        </Pending>
        <div style={{ "margin-top": "0.6rem" }}>
          <Button
            disabled={cart.count() === 0}
            onClick={() =>
              void cart
                .checkout({ navigate: false })
                .then(setHandoff)
                .catch(() => {})
            }
          >
            Checkout
          </Button>
        </div>
      </Card>
      <For each={cart.warnings()}>{w => <Alert variant="warning">{w.message}</Alert>}</For>
      <Show when={handoff()}>
        {h => (
          <Alert>
            {h().kind === "redirect" ? (
              <>
                Redirect to the hosted checkout:{" "}
                <a href={(h() as { url: string }).url} target="_blank" rel="noreferrer">
                  open
                </a>
              </>
            ) : (
              <>
                <code>{h().kind}</code> handoff: this engine has no hosted checkout, so your app
                renders its own checkout route.
              </>
            )}
          </Alert>
        )}
      </Show>
    </Loading>
  );
}
