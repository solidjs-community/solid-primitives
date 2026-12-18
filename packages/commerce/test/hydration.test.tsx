import { afterEach, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";

// The server half imports the built package (dist): run `pnpm -w build` before trusting these.
const cwd = import.meta.dirname + "/..";

/**
 * Wraps `body` (JSX using `commerce` primitives) in a provider over a zero-latency memory
 * adapter. `setup` runs at module top level (top-level await is allowed).
 */
const app = (body: string, { setup = "", storage = "storage" } = {}) => `
import { For, Loading, Show } from "solid-js";
import { isServer } from "@solidjs/web";
import {
  CommerceProvider,
  createCatalog,
  createMoneyFormat,
  createPredictiveSearch,
  createProduct,
  createVariantSelection,
  formatPrice,
  memoryCartRefStorage,
  useCart,
  useWishlist,
} from "@solid-primitives/commerce";
import { makeMemoryAdapter } from "@solid-primitives/commerce/testing";

const MARKET = { country: "US", language: "en", currencyCode: "USD" };
const adapter = makeMemoryAdapter();
const storage = memoryCartRefStorage();
${setup}

function Body() {
  ${body}
}

export default function App() {
  return (
    <main>
      <CommerceProvider adapter={adapter} market={MARKET} cartRefStorage={${storage}} marketCookie={false}>
        <Body />
      </CommerceProvider>
      <span id="after">after</span>
    </main>
  );
}
`;

let result: HydrationRoundTripResult | undefined;
afterEach(() => {
  result?.cleanup();
  result = undefined;
  localStorage.clear();
  history.replaceState(null, "", "/");
});

const text = (id: string) => result!.container.querySelector(`#${id}`)?.textContent;
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0));
  flush();
};
/** Lets `afterHydration` (rAF) callbacks run. */
const nextFrame = async () => {
  await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));
  await settle();
};

/** No console noise, and the server's `<main>` was claimed rather than re-created. */
function expectHydrated(): void {
  expect(result!.consoleMessages).toEqual([]);
  const main = result!.serverNodes.find(node => node.nodeName === "MAIN");
  expect(main).toBeDefined();
  expect(result!.container.querySelector("main")).toBe(main);
  expect(text("after")).toBe("after");
}

describe("commerce hydration", () => {
  it("cart summary: an empty cart renders the same on both sides", async () => {
    result = await renderHydrationRoundTrip(
      app(`
  const cart = useCart();
  const fmt = createMoneyFormat();
  return (
    <Loading fallback={<i>loading</i>}>
      <b id="count">{cart.count()}</b>
      <b id="total">{fmt(cart.totals()?.total) || "-"}</b>
      <b id="has">{String(cart.cart() !== null)}</b>
    </Loading>
  );`),
      cwd,
      { stream: true },
    );
    expect(result.html).toContain(">0<");
    await settle();
    expectHydrated();
    expect([text("count"), text("total"), text("has")]).toEqual(["0", "-", "false"]);
  });

  it("cart summary: adopts a cart the server loaded from the request", async () => {
    result = await renderHydrationRoundTrip(
      app(
        `
  const cart = useCart();
  const fmt = createMoneyFormat();
  return (
    <Loading fallback={<i>loading</i>}>
      <b id="count">{cart.count()}</b>
      <b id="total">{fmt(cart.totals()?.total) || "-"}</b>
      <ul><For each={cart.lines}>{line => <li>{line.title} x{line.quantity}</li>}</For></ul>
    </Loading>
  );`,
        {
          // Server: a real cart behind the "request cookie". Client: the browser has a ref too,
          // but must adopt the served cart instead of reloading it during hydration.
          setup: `
const created = isServer
  ? await adapter.cart.create([{ merchandiseId: "var_cap_red", quantity: 2 }], { market: MARKET })
  : { ref: { adapter: "memory", v: 1, data: "client?key=never-read" } };
const requestStorage = { get: () => created.ref, set: () => {} };`,
          storage: "requestStorage",
        },
      ),
      cwd,
      { stream: true },
    );
    expect(result.html).toContain("$40.00");
    expect(result.html).not.toContain("?key=");
    await settle();
    await nextFrame();
    expectHydrated();
    expect([text("count"), text("total")]).toEqual(["2", "$40.00"]);
    expect(result.container.querySelector("li")?.textContent).toBe("Cap x2");
  });

  it("PDP: product and variant picker hydrate with the server's selection", async () => {
    result = await renderHydrationRoundTrip(
      app(`
  const product = createProduct(() => ({ slug: "classic-tee" }));
  const picker = createVariantSelection(product, { fallback: "first-available" });
  const fmt = createMoneyFormat();
  return (
    <Loading fallback={<i>loading</i>}>
      <h1 id="title">{product()?.title}</h1>
      <b id="price">{fmt(picker.price())}</b>
      <b id="variant">{picker.variant()?.title}</b>
      <For each={picker.options()}>
        {option => (
          <fieldset>
            <legend>{option.name}</legend>
            <For each={option.values}>
              {value => (
                <button aria-pressed={value.selected} disabled={!value.available}>
                  {value.value.label}
                </button>
              )}
            </For>
          </fieldset>
        )}
      </For>
      <b id="buy">{String(picker.canAddToCart())}</b>
    </Loading>
  );`),
      cwd,
      { stream: true },
    );
    await settle();
    expectHydrated();
    expect([text("title"), text("price"), text("variant"), text("buy")]).toEqual([
      "Classic Tee",
      "$25.00",
      "S / Black",
      "true",
    ]);
    const buttons = [...result.container.querySelectorAll("button")].map(b => b.textContent);
    expect(buttons).toEqual(["S", "M", "L", "Black", "White"]);
  });

  it("PLP: catalog items and facets hydrate", async () => {
    result = await renderHydrationRoundTrip(
      app(`
  const plp = createCatalog(() => ({ collection: "apparel" }));
  return (
    <Loading fallback={<i>loading</i>}>
      <ul id="items">
        <For each={plp.items()}>{p => <li>{p.title}: {p.price ? formatPrice(p.price, { locale: "en-US" }) : ""}</li>}</For>
      </ul>
      <ul id="facets">
        <For each={plp.facets()}>{f => <li>{f.label} ({f.values.length})</li>}</For>
      </ul>
      <b id="total">{plp.pageInfo()?.total}</b>
    </Loading>
  );`),
      cwd,
      { stream: true },
    );
    await settle();
    expectHydrated();
    const items = [...result.container.querySelectorAll("#items li")].map(li => li.textContent);
    expect(items).toEqual(["Classic Tee: $25.00", "Hoodie: $60.00", "Socks: from $8.50"]);
    expect(text("total")).toBe("3");
    expect(result.container.querySelectorAll("#facets li").length).toBeGreaterThan(0);
  });

  it("wishlist count: empty on the server and while hydrating, then the stored list", async () => {
    localStorage.setItem("commerce.wishlist", JSON.stringify([{ productId: "prod_cap" }]));
    result = await renderHydrationRoundTrip(
      app(`
  const wishlist = useWishlist();
  return <b id="wishlist">{wishlist.items().length}</b>;`),
      cwd,
      { stream: true },
    );
    // The server cannot see localStorage, and hydration must reproduce what it rendered.
    expect(result.html).toContain(">0<");
    await settle();
    expectHydrated();
    expect(text("wishlist")).toBe("1");
  });

  it("URL-synced PDP and PLP, plus predictive search, keep hydration ids aligned", async () => {
    result = await renderHydrationRoundTrip(
      app(`
  const product = createProduct(() => ({ slug: "hoodie" }));
  const picker = createVariantSelection(product, { searchParams: true });
  const plp = createCatalog(() => ({ collection: "accessories" }), { searchParams: true });
  const search = createPredictiveSearch(() => "tee", { debounce: 0 });
  const wishlist = useWishlist();
  return (
    <Loading fallback={<i>loading</i>}>
      <b id="selected">{JSON.stringify(picker.selected())}</b>
      <b id="count">{plp.items().length}</b>
      <b id="search">{search().products.length}</b>
      <b id="wishlist">{wishlist.count()}</b>
    </Loading>
  );`),
      cwd,
      { stream: true },
    );
    // Server rendered empty predictive search and empty wishlist.
    expect(result.html).toContain('id="search">0<');
    expect(result.html).toContain('id="wishlist">0<');
    await settle();
    expectHydrated();
    expect([text("selected"), text("count"), text("search"), text("wishlist")]).toEqual([
      JSON.stringify({ Size: "S", Color: "Grey" }),
      "3",
      "1",
      "0",
    ]);
  });
});
