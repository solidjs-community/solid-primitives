import { createSignal, Loading, Show } from "solid-js";
import { createMoneyFormat, useCart, useMarket } from "@solid-primitives/commerce";
import { Alert, Button, Card, Container, Label, StatRow } from "../../../../.storybook/ui/index.js";
import { Chips, DemoStore, Pending, demoAdapter } from "./shared.tsx";

function Switcher() {
  const cart = useCart();
  const { market, markets, switchMarket } = useMarket();
  // Formats with the current market's language unless a locale is given.
  const fmt = createMoneyFormat();
  const [note, setNote] = createSignal<string>();

  const choose = (id: string) => {
    const option = markets()?.find(m => m.id === id);
    if (!option) return;
    setNote(undefined);
    // Moves the cart to the new market (the engine re-prices it), then commits the market.
    switchMarket(option.market)
      .then(r =>
        setNote(r.warnings.map(w => w.message).join(" ") || `Switched to ${option.label}.`),
      )
      .catch(e => setNote(String(e?.message ?? e)));
  };

  return (
    <Container width={420}>
      <Loading fallback={<Card>Loading markets…</Card>}>
        <Label>Market</Label>
        <Chips
          items={(markets() ?? []).map(m => ({
            key: m.id,
            label: `${m.label} (${m.currency.code})`,
            selected: m.market.country === market().country,
          }))}
          onSelect={choose}
        />
        <Card>
          <StatRow label="Market" value={`${market().country} · ${market().currencyCode}`} />
          <StatRow label="Items" value={cart.count()} />
          <Pending when={cart.isCostPending()}>
            <StatRow label="Total" value={fmt(cart.totals()?.total) || "—"} />
          </Pending>
        </Card>
        <Button
          variant="outline"
          onClick={() =>
            void cart.add({ merchandiseId: "var_hoodie_s_grey", quantity: 1 }).catch(() => {})
          }
        >
          Add a hoodie
        </Button>
      </Loading>
      <Show when={note()}>{n => <Alert>{n()}</Alert>}</Show>
    </Container>
  );
}

export function MarketSwitcher() {
  return (
    <DemoStore adapter={demoAdapter()}>
      <Switcher />
    </DemoStore>
  );
}
