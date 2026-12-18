import { afterEach, describe, expect, it } from "vitest";
import { flush, OBSERVE, runWithOwner } from "solid-js";
import { createCommerce, type Commerce } from "../src/context.ts";
import { CommerceError } from "../src/errors.ts";
import { memoryCartRefStorage } from "../src/cart/storage.ts";
import { makeMemoryAdapter, type MemoryAdapterOptions } from "../src/testing/index.ts";
import type { Market } from "../src/types.ts";

const US: Market = { country: "US", language: "en", currencyCode: "USD" };
const CA: Market = { country: "CA", language: "en", currencyCode: "CAD" };
const TEE = "var_classic_tee_s_black";
const CAP = "var_cap_red";

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const settle = async (ms = 0) => {
  if (ms) await sleep(ms);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  flush();
};
async function waitFor(pred: () => boolean, timeout = 1000) {
  const end = Date.now() + timeout;
  while (!pred()) {
    if (Date.now() > end) throw new Error("waitFor timed out");
    await settle(2);
  }
}
/** Call an action-backed API from outside any owner (ACTION_CALLED_IN_OWNED_SCOPE). */
const act = <T>(fn: () => Promise<T>): Promise<T> => runWithOwner(null, fn);

const instances: Commerce[] = [];
afterEach(() => {
  while (instances.length) instances.pop()!.dispose();
  flush();
});

function setup(o: MemoryAdapterOptions = {}, market: Market = US) {
  const adapter = makeMemoryAdapter({ latency: 5, ...o });
  const storage = memoryCartRefStorage();
  const commerce = createCommerce({
    adapter,
    market,
    cartRefStorage: storage,
    marketCookie: false,
  });
  instances.push(commerce);
  return { adapter, state: adapter.state, storage, commerce, cart: commerce.cart };
}

function captureDiagnostics() {
  const capture = OBSERVE?.diagnostics.capture();
  return () => (capture?.stop() ?? []).map(e => e.code);
}

describe("createCart", () => {
  it("becomes ready with a null cart when there is no ref", async () => {
    const { cart, state } = setup();
    expect(cart.ready()).toBe(false);
    await waitFor(() => cart.ready());
    expect(cart.cart()).toBeNull();
    expect(cart.lines).toEqual([]);
    expect(cart.count()).toBe(0);
    expect(state.count("cart.get")).toBe(0);
  });

  it("add before the first load is queued, with no OPTIMISTIC_WRITE_BEFORE_LOAD", async () => {
    const diags = captureDiagnostics();
    const { cart } = setup({ latency: 20 });
    expect(cart.ready()).toBe(false);
    const res = await act(() => cart.add({ merchandiseId: TEE, quantity: 2 }));
    expect(res.cart!.lines).toHaveLength(1);
    await waitFor(() => cart.cart() !== null);
    expect(cart.lines.map(l => [l.merchandiseId, l.quantity])).toEqual([[TEE, 2]]);
    expect(cart.count()).toBe(2);
    expect(diags()).not.toContain("OPTIMISTIC_WRITE_BEFORE_LOAD");
  });

  it("shows the optimistic quantity immediately, then the server value", async () => {
    const { cart } = setup();
    await waitFor(() => cart.ready());
    await act(() => cart.add({ merchandiseId: TEE, quantity: 1 }));
    await waitFor(() => cart.lines.length === 1 && !!cart.lines[0]!.cost);
    const id = cart.lines[0]!.id;

    const p = act(() => cart.updateQuantity(id, 3));
    flush();
    expect(cart.lines[0]!.quantity).toBe(3);
    expect(cart.lines[0]!.cost).toBeUndefined(); // no client-side money
    expect(cart.count()).toBe(3);
    expect(cart.isLinePending(id)).toBe(true);
    expect(cart.isCostPending()).toBe(true);
    expect(cart.cart()!.lines[0]!.quantity).toBe(1); // server truth unchanged until settle

    await p;
    await waitFor(() => !cart.isCostPending());
    expect(cart.lines[0]!.quantity).toBe(3);
    expect(cart.lines[0]!.cost).toBeDefined();
    expect(cart.cart()!.lines[0]!.quantity).toBe(3);
    expect(cart.isLinePending(id)).toBe(false);
    expect(cart.count()).toBe(3);
  });

  it("an optimistic add shows a temp line and count, then the confirmed line", async () => {
    const { cart } = setup();
    await waitFor(() => cart.ready());
    const p = act(() =>
      cart.add({ merchandiseId: CAP, quantity: 2 }, { title: "Cap", variantTitle: "Red" }),
    );
    flush();
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]!.id).toMatch(/^optimistic:/);
    expect(cart.lines[0]!.title).toBe("Cap");
    expect(cart.count()).toBe(2);
    expect(cart.isLinePending(cart.lines[0]!.id)).toBe(true);
    await p;
    await waitFor(() => !cart.lines[0]!.id.startsWith("optimistic:"));
    expect(cart.lines).toHaveLength(1);
    expect(cart.count()).toBe(2);
  });

  it("updating a not-yet-confirmed line waits for its real id", async () => {
    const { cart, state } = setup();
    await waitFor(() => cart.ready());
    const added = act(() => cart.add({ merchandiseId: CAP, quantity: 1 }));
    flush();
    const tempId = cart.lines[0]!.id;
    const updated = act(() => cart.updateQuantity(tempId, 4));
    flush();
    expect(cart.lines[0]!.quantity).toBe(4);
    await Promise.all([added, updated]);
    await waitFor(() => !cart.isCostPending() && cart.cart()?.lines[0]?.quantity === 4);
    expect(cart.lines.map(l => l.quantity)).toEqual([4]);
    const call = state.calls.find(c => c.op === "cart.updateLines")!;
    expect((call.args[1] as { id: string }[])[0]!.id).not.toMatch(/^optimistic:/);
  });

  it("a throw reverts the optimistic write and sets lineError", async () => {
    let fail = false;
    const { cart } = setup({
      faults: op =>
        fail && op === "cart.updateLines" ? new CommerceError("engine", "boom") : undefined,
    });
    await waitFor(() => cart.ready());
    await act(() => cart.add({ merchandiseId: TEE, quantity: 1 }));
    await waitFor(() => cart.lines.length === 1 && !!cart.lines[0]!.cost);
    const id = cart.lines[0]!.id;

    fail = true;
    const p = act(() => cart.updateQuantity(id, 5));
    flush();
    expect(cart.lines[0]!.quantity).toBe(5);
    await expect(p).rejects.toMatchObject({ code: "engine" });
    await settle();
    expect(cart.lines[0]!.quantity).toBe(1);
    expect(cart.isLinePending(id)).toBe(false);
    expect(cart.lineError(id)?.code).toBe("engine");
    expect(cart.count()).toBe(1);

    // the next successful mutation of the line clears it
    fail = false;
    await act(() => cart.updateQuantity(id, 2));
    await settle();
    expect(cart.lineError(id)).toBeUndefined();
  });

  it("a failed add removes the temp line and records the error under the merchandise id", async () => {
    const { cart } = setup({
      faults: op => (op === "cart.create" ? new CommerceError("out-of-stock", "gone") : undefined),
    });
    await waitFor(() => cart.ready());
    const p = act(() => cart.add({ merchandiseId: CAP, quantity: 1 }));
    flush();
    expect(cart.lines).toHaveLength(1);
    await expect(p).rejects.toBeInstanceOf(CommerceError);
    await settle();
    expect(cart.lines).toHaveLength(0);
    expect(cart.lineError(CAP)?.code).toBe("out-of-stock");
  });

  it("a silent clamp produces a warning and the server value", async () => {
    const { cart } = setup({ clampQuantity: 2, silentClamp: true });
    await waitFor(() => cart.ready());
    await act(() => cart.add({ merchandiseId: TEE, quantity: 1 }));
    await waitFor(() => cart.lines.length === 1 && !!cart.lines[0]!.cost);
    const id = cart.lines[0]!.id;
    const p = act(() => cart.updateQuantity(id, 5));
    flush();
    expect(cart.lines[0]!.quantity).toBe(5);
    const res = await p;
    await waitFor(() => !cart.isCostPending());
    expect(cart.lines[0]!.quantity).toBe(2);
    expect(res.warnings.map(w => w.code)).toContain("quantity-adjusted");
    expect(cart.warnings().find(w => w.code === "quantity-adjusted")).toMatchObject({
      requested: 5,
      actual: 2,
    });
  });

  it("remove is optimistic", async () => {
    const { cart } = setup();
    await waitFor(() => cart.ready());
    await act(() =>
      cart.add([
        { merchandiseId: TEE, quantity: 1 },
        { merchandiseId: CAP, quantity: 1 },
      ]),
    );
    await waitFor(() => cart.lines.length === 2 && cart.lines.every(l => !!l.cost));
    const id = cart.lines[0]!.id;
    const p = act(() => cart.remove(id));
    flush();
    expect(cart.lines).toHaveLength(1);
    expect(cart.count()).toBe(1);
    await p;
    await waitFor(() => !cart.isCostPending());
    expect(cart.lines).toHaveLength(1);
    expect(cart.cart()!.lines).toHaveLength(1);
  });

  it("discount codes come from the server and cost reads as pending meanwhile", async () => {
    const { cart } = setup();
    await waitFor(() => cart.ready());
    await act(() => cart.add({ merchandiseId: TEE, quantity: 1 }));
    await waitFor(() => cart.cart() !== null);
    const p = act(() => cart.applyDiscount("SAVE10"));
    flush();
    expect(cart.isCostPending()).toBe(true);
    await p;
    await waitFor(() => !cart.isCostPending());
    expect(cart.discountCodes().map(d => d.code)).toEqual(["SAVE10"]);
    expect(cart.totals()?.discount).toBeDefined();
  });

  it("checkout returns the handoff and does not navigate with navigate:false", async () => {
    const { cart } = setup();
    await waitFor(() => cart.ready());
    await act(() => cart.add({ merchandiseId: TEE, quantity: 1 }));
    const href = window.location.href;
    const handoff = await cart.checkout({ navigate: false });
    expect(handoff.kind).toBe("redirect");
    expect(window.location.href).toBe(href);
  });

  it("an add during a market switch is gated (no OPTIMISTIC_WRITE_WHILE_LOADING) and lands in the new market", async () => {
    const { commerce, cart, state } = setup();
    await waitFor(() => cart.ready());
    await act(() => cart.add({ merchandiseId: TEE, quantity: 1 }));
    await waitFor(() => cart.cart() !== null);

    const diags = captureDiagnostics();
    const switching = act(() => commerce.switchMarket(CA));
    const adding = act(() => cart.add({ merchandiseId: CAP, quantity: 1 }));
    flush();
    expect(cart.lines).toHaveLength(1); // held in the outbox, not projected onto the old market
    await Promise.all([switching, adding]);
    await waitFor(() => cart.lines.length === 2 && !cart.isCostPending());
    expect(commerce.market()).toEqual(CA);
    expect(cart.cart()!.currencyCode).toBe("CAD");
    const ops = state.calls.map(c => c.op);
    expect(ops.indexOf("cart.setMarket")).toBeLessThan(ops.lastIndexOf("cart.addLines"));
    const codes = diags();
    expect(codes).not.toContain("OPTIMISTIC_WRITE_WHILE_LOADING");
    expect(codes).not.toContain("OPTIMISTIC_WRITE_BEFORE_LOAD");
  });

  it("mutations reject when the session is gone", async () => {
    const { cart, commerce } = setup();
    await waitFor(() => cart.ready());
    commerce.session.dispose();
    await expect(act(() => cart.add({ merchandiseId: TEE, quantity: 1 }))).rejects.toMatchObject({
      code: "disposed",
    });
  });
});
