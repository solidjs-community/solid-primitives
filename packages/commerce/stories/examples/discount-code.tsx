import { createSignal, For, Loading, Show } from "solid-js";
import { createMoneyFormat, useCart } from "@solid-primitives/commerce";
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  StatRow,
  TextField,
} from "../../../../.storybook/ui/index.js";
import { DemoStore, Pending, demoAdapter } from "./shared.tsx";

function DiscountForm() {
  const cart = useCart();
  const fmt = createMoneyFormat();
  const [code, setCode] = createSignal("SAVE10");
  const [error, setError] = createSignal<string>();

  const apply = () => {
    setError(undefined);
    // A code the engine rejects is a warning (or `applicable: false`), not a thrown error.
    cart.applyDiscount(code().trim()).catch(e => setError(String(e?.message ?? e)));
  };

  return (
    <Container width={420}>
      <Loading fallback={<Card>Loading cart…</Card>}>
        <Show
          when={cart.count() > 0}
          fallback={
            <Button
              onClick={() =>
                void cart
                  .add({ merchandiseId: "var_classic_tee_m_black", quantity: 2 })
                  .catch(() => {})
              }
            >
              Add 2 tees to start
            </Button>
          }
        >
          <div style={{ display: "flex", gap: "0.5rem", "align-items": "end" }}>
            <TextField
              label="Discount code (try SAVE10, SAVE20, NOPE)"
              value={code()}
              onChange={setCode}
            />
            <Button onClick={apply}>Apply</Button>
          </div>
          <div style={{ display: "flex", gap: "0.4rem", "flex-wrap": "wrap" }}>
            <For each={cart.discountCodes()}>
              {d => (
                <Badge variant={d.applicable ? "success" : "warning"}>
                  {d.code} {d.applicable ? "" : "(not applicable)"}{" "}
                  <button
                    type="button"
                    aria-label={`Remove ${d.code}`}
                    onClick={() => void cart.removeDiscount(d.code).catch(() => {})}
                  >
                    ✕
                  </button>
                </Badge>
              )}
            </For>
          </div>
          <Card>
            <Pending when={cart.isCostPending()}>
              <StatRow label="Subtotal" value={fmt(cart.totals()?.merchandiseSubtotal) || "—"} />
              <StatRow label="Discount" value={fmt(cart.totals()?.discount) || "—"} />
              <StatRow label="Total" value={fmt(cart.totals()?.total) || "—"} />
            </Pending>
          </Card>
        </Show>
      </Loading>
      <For each={cart.warnings()}>{w => <Alert variant="warning">{w.message}</Alert>}</For>
      <Show when={error()}>{e => <Alert variant="error">{e()}</Alert>}</Show>
    </Container>
  );
}

export function DiscountCode() {
  return (
    <DemoStore adapter={demoAdapter()}>
      <DiscountForm />
    </DemoStore>
  );
}
