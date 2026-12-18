import { createSignal, For, Loading, Show } from "solid-js";
import { createMoneyFormat, useCart, type CheckoutHandoff } from "@solid-primitives/commerce";
import {
  Alert,
  Badge,
  Button,
  ButtonRow,
  Card,
  Container,
  Separator,
  StatRow,
} from "../../../../.storybook/ui/index.js";
import { DemoStore, Pending, demoAdapter } from "./shared.tsx";

const QUICK_ADD = [
  { label: "Classic Tee · M / Black", merchandiseId: "var_classic_tee_m_black" },
  { label: "Cap · Red", merchandiseId: "var_cap_red" },
  // Only 3 in stock: adding more shows a "quantity-adjusted" warning.
  { label: "Hoodie · M / Grey", merchandiseId: "var_hoodie_m_grey" },
];

function Drawer() {
  const cart = useCart();
  const fmt = createMoneyFormat();
  const [handoff, setHandoff] = createSignal<CheckoutHandoff>();
  const [error, setError] = createSignal<string>();

  // Every cart action returns a promise; surface failures instead of leaving them unhandled.
  const run = (work: Promise<unknown>) => {
    setError(undefined);
    work.catch(e => setError(e instanceof Error ? e.message : String(e)));
  };

  return (
    <Container width={420}>
      <ButtonRow>
        <For each={QUICK_ADD}>
          {item => (
            <Button
              variant="outline"
              onClick={() => run(cart.add({ merchandiseId: item.merchandiseId, quantity: 1 }))}
            >
              + {item.label}
            </Button>
          )}
        </For>
      </ButtonRow>

      <Loading fallback={<Card>Loading cart…</Card>}>
        <Card>
          <StatRow label="Items" value={cart.count()} />
          <Separator />
          <Show when={cart.lines.length} fallback={<p>Your cart is empty.</p>}>
            <For each={cart.lines}>
              {line => (
                <div
                  style={{
                    display: "flex",
                    "align-items": "center",
                    gap: "0.5rem",
                    padding: "0.3rem 0",
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div>{line.title}</div>
                    <small>{line.variantTitle}</small>
                  </div>
                  <Button
                    variant="ghost"
                    aria-label="Decrease"
                    onClick={() => run(cart.updateQuantity(line.id, line.quantity - 1))}
                  >
                    −
                  </Button>
                  <span>{line.quantity}</span>
                  <Button
                    variant="ghost"
                    aria-label="Increase"
                    onClick={() => run(cart.updateQuantity(line.id, line.quantity + 1))}
                  >
                    +
                  </Button>
                  <Show when={cart.isLinePending(line.id)}>
                    <Badge variant="info">saving</Badge>
                  </Show>
                  <Button
                    variant="ghost"
                    aria-label="Remove"
                    onClick={() => run(cart.remove(line.id))}
                  >
                    ✕
                  </Button>
                </div>
              )}
            </For>
          </Show>
          <Separator />
          {/* Totals come only from the server: while a mutation is in flight they dim instead of being guessed. */}
          <Pending when={cart.isCostPending()}>
            <StatRow label="Subtotal" value={fmt(cart.totals()?.merchandiseSubtotal) || "—"} />
            <StatRow label="Total" value={fmt(cart.totals()?.total) || "—"} />
          </Pending>
        </Card>
        <Button
          disabled={cart.count() === 0}
          onClick={() => run(cart.checkout({ navigate: false }).then(setHandoff))}
        >
          Checkout
        </Button>
      </Loading>

      <For each={cart.warnings()}>{w => <Alert variant="warning">{w.message}</Alert>}</For>
      <Show when={error()}>{message => <Alert variant="error">{message()}</Alert>}</Show>
      <Show when={handoff()}>
        {h => (
          <Alert>
            Checkout handoff: <code>{JSON.stringify(h())}</code>
          </Alert>
        )}
      </Show>
    </Container>
  );
}

export function CartDrawer() {
  return (
    <DemoStore adapter={demoAdapter()}>
      <Drawer />
    </DemoStore>
  );
}
