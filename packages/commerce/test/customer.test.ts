import { afterEach, describe, expect, it } from "vitest";
import { flush, isPending, runWithOwner } from "solid-js";
import { createCommerce, type Commerce } from "../src/context.ts";
import { createCustomer } from "../src/customer.ts";
import { isCommerceError } from "../src/errors.ts";
import { memoryCartRefStorage } from "../src/cart/storage.ts";
import { makeMemoryAdapter, type MemoryAdapterOptions } from "../src/testing/index.ts";
import type { Market } from "../src/types.ts";

const US: Market = { country: "US", language: "en", currencyCode: "USD" };
const TEE = "var_classic_tee_s_black";

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const settle = async (ms = 0) => {
  if (ms) await sleep(ms);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  flush();
};
async function waitFor(pred: () => boolean, timeout = 1000) {
  const end = Date.now() + timeout;
  for (;;) {
    let ok = false;
    try {
      ok = pred();
    } catch {
      ok = false;
    }
    if (ok) return;
    if (Date.now() > end) throw new Error("waitFor timed out");
    await settle(2);
  }
}
const act = <T>(fn: () => Promise<T>): Promise<T> => runWithOwner(null, fn);

const instances: Commerce[] = [];
afterEach(() => {
  while (instances.length) instances.pop()!.dispose();
  flush();
});

function setup(o: MemoryAdapterOptions = {}) {
  const adapter = makeMemoryAdapter({ latency: 2, ...o });
  const commerce = createCommerce({
    adapter,
    market: US,
    cartRefStorage: memoryCartRefStorage(),
    marketCookie: false,
  });
  instances.push(commerce);
  const customer = createCustomer({ commerce });
  return { adapter, state: adapter.state, commerce, customer };
}

const creds = { kind: "credentials", email: "demo@example.com", password: "password" } as const;

describe("createCustomer", () => {
  it("is one instance per commerce", () => {
    const { commerce, customer } = setup();
    expect(createCustomer({ commerce })).toBe(customer);
  });

  it("starts logged out", async () => {
    const { customer } = setup();
    await waitFor(() => customer.customer() === null);
    expect(customer.isLoggedIn()).toBe(false);
  });

  it("credential login attaches the cart (explicit) and refreshes cart and customer", async () => {
    const { customer, commerce, state } = setup();
    await waitFor(() => commerce.cart.ready());
    await act(() => commerce.cart.add({ merchandiseId: TEE, quantity: 1 }));
    await waitFor(() => commerce.cart.cart() !== null);
    await waitFor(() => customer.customer() === null);
    const getsBefore = state.count("cart.get");
    const customerGets = state.count("customer.get");

    const p = act(() => customer.login(creds));
    flush();
    expect(isPending(() => customer.customer())).toBe(true);
    const step = await p;
    expect(step.kind).toBe("done");
    expect(state.count("cart.attachCustomer")).toBe(1);

    await waitFor(() => customer.isLoggedIn());
    expect(customer.customer()!.email).toBe("demo@example.com");
    expect(state.count("customer.get")).toBeGreaterThan(customerGets);
    // the cart was re-read (served from the attach result or a fresh get), lines untouched
    await waitFor(() => commerce.cart.cart()?.lines.length === 1);
    expect(state.count("cart.get")).toBeGreaterThanOrEqual(getsBefore);
    expect(state.onlyCart()!.customerId).toBeDefined();
  });

  it("login without a cart does not fail (nothing to attach)", async () => {
    const { customer, state } = setup();
    await waitFor(() => customer.customer() === null);
    const step = await act(() => customer.login(creds));
    expect(step.kind).toBe("done");
    await waitFor(() => customer.isLoggedIn());
    expect(state.count("cart.attachCustomer")).toBe(0);
  });

  it("does not call attachCustomer for merge-on-login engines", async () => {
    const { customer, commerce, state } = setup({
      capabilities: { customer: { cartAssociation: "merge-on-login" } },
    });
    await waitFor(() => commerce.cart.ready());
    await act(() => commerce.cart.add({ merchandiseId: TEE, quantity: 1 }));
    await act(() => customer.login(creds));
    await waitFor(() => customer.isLoggedIn());
    expect(state.count("cart.attachCustomer")).toBe(0);
  });

  it("rejects bad credentials and stays logged out", async () => {
    const { customer } = setup();
    await waitFor(() => customer.customer() === null);
    const err = await act(() =>
      customer.login({ kind: "credentials", email: "demo@example.com", password: "nope" }),
    ).catch(e => e);
    expect(isCommerceError(err, "unauthenticated")).toBe(true);
    await settle(5);
    expect(customer.isLoggedIn()).toBe(false);
  });

  it("logout clears the customer", async () => {
    const { customer } = setup();
    await act(() => customer.login(creds));
    await waitFor(() => customer.isLoggedIn());
    await act(() => customer.logout());
    await waitFor(() => !customer.isLoggedIn());
    expect(customer.customer()).toBeNull();
  });

  it("register logs in when supported", async () => {
    const { customer } = setup();
    expect(customer.register).toBeTypeOf("function");
    const step = await act(() =>
      customer.register!({ email: "new@example.com", password: "pw", firstName: "N" }),
    );
    expect(step.kind).toBe("done");
    await waitFor(() => customer.customer()?.email === "new@example.com");
  });

  it("has no register when the capability is off", () => {
    const { customer } = setup({ capabilities: { customer: { register: false } } });
    expect(customer.register).toBeUndefined();
  });

  it("redirect login returns the URL without navigating when navigate:false, then completes", async () => {
    const { customer } = setup({ capabilities: { customer: { login: ["redirect"] } } });
    const step = await act(() =>
      customer.login({ kind: "redirect", returnTo: "/account" }, { navigate: false }),
    );
    expect(step.kind).toBe("redirect");
    const url = new URL((step as { url: string }).url);
    expect(customer.isLoggedIn()).toBe(false);
    const done = await act(() => customer.completeLogin(`state=${url.searchParams.get("state")}`));
    expect(done.kind).toBe("done");
    await waitFor(() => customer.isLoggedIn());
  });

  it("rejects a login kind the engine does not support", async () => {
    const { customer } = setup();
    const err = await act(() => customer.login({ kind: "redirect", returnTo: "/" })).catch(e => e);
    expect(isCommerceError(err, "unsupported")).toBe(true);
  });

  it("without customer capability: customer() is null and actions throw unsupported", async () => {
    const { customer, state } = setup({ capabilities: { customer: false, wishlist: false } });
    flush();
    expect(customer.customer()).toBeNull();
    expect(customer.isLoggedIn()).toBe(false);
    for (const p of [
      act(() => customer.login(creds)),
      act(() => customer.logout()),
      act(() => customer.completeLogin("state=x")),
    ]) {
      const err = await p.catch(e => e);
      expect(isCommerceError(err, "unsupported")).toBe(true);
    }
    expect(customer.register).toBeUndefined();
    expect(state.count("customer.get")).toBe(0);
  });
});
