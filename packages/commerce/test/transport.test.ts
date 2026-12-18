import { describe, expect, it, vi } from "vitest";
import {
  COMMERCE_OPS,
  checkCapabilities,
  type Capabilities,
  type CommerceAdapter,
  type SessionStore,
} from "../src/adapter.ts";
import { makeCartSession } from "../src/cart/session.ts";
import { marketScope, memoryCartRefStorage } from "../src/cart/storage.ts";
import { CommerceError } from "../src/errors.ts";
import {
  makeCommerceHandler,
  makeRemoteAdapter,
  serverCartRef,
  type CommerceHandlerOptions,
  type CommerceTransport,
} from "../src/transport.ts";
import {
  makeMemoryAdapter,
  runAdapterConformance,
  type ConformanceFixtures,
  type MemoryAdapterOptions,
} from "../src/testing/index.ts";
import type { Cart, CartRef, CartResult, LineInput, Market } from "../src/types.ts";

// Minimal inline fake adapter for handler edge cases (forged ctx, leaked internals). The memory
// adapter runs through the same handler + wire at the end of this file.
const caps = {
  cart: {
    identity: "ref",
    createEmpty: true,
    discounts: { mode: "replace", max: 5 },
    giftCards: false,
    lineMerge: "merge",
    zeroQuantity: "removes",
    concurrency: "last-write-wins",
    marketSwitch: "in-place",
    marketSwitchDropsDiscounts: false,
    checkout: "redirect",
    nestedLines: false,
  },
  product: { variantResolution: "client", customizations: false, lookupBy: ["slug"] },
  catalog: {
    pagination: "cursor",
    total: "none",
    facets: "none",
    facetCounts: false,
    filtersWithoutCollection: "none",
    sorts: [],
    predictive: false,
  },
  markets: "fixed",
  customer: {
    login: ["redirect"],
    register: false,
    cartAssociation: "merge-on-login",
    requiresServer: true,
  },
  wishlist: false,
  environment: "server-only",
} satisfies Capabilities;

const SECRET = "secret-key-";

function fakeAdapter() {
  const carts = new Map<
    string,
    { lines: { id: string; merchandiseId: string; quantity: number }[]; codes: string[] }
  >();
  let n = 0;
  const seen: { ctx: any[]; refs: (CartRef | null)[] } = { ctx: [], refs: [] };
  const view = (data: string): CartResult => {
    const c = carts.get(data)!;
    const cart: Cart = {
      publicId: `public-${data.slice(SECRET.length)}`,
      lines: c.lines.map(l => ({
        id: l.id,
        quantity: l.quantity,
        merchandise: { id: l.merchandiseId },
      })) as any,
      totalQuantity: c.lines.reduce((a, l) => a + l.quantity, 0),
      totals: { estimated: true },
      currencyCode: "USD",
      discountCodes: c.codes.map(code => ({ code, applicable: true })),
    };
    return { cart, ref: { adapter: "fake", v: 1, data }, warnings: [] };
  };
  const lookup = (ref: CartRef | null) => {
    seen.refs.push(ref);
    if (!ref || !carts.has(ref.data)) throw new CommerceError("cart-gone", "gone");
    return ref.data;
  };
  const add = (data: string, lines: LineInput[]) => {
    for (const l of lines)
      carts
        .get(data)!
        .lines.push({ id: `line-${++n}`, merchandiseId: l.merchandiseId, quantity: l.quantity });
  };
  const adapter: CommerceAdapter = {
    name: "fake",
    capabilities: caps,
    cart: {
      async get(ref, ctx) {
        seen.ctx.push(ctx);
        seen.refs.push(ref);
        if (!ref || !carts.has(ref.data)) return { cart: null, ref: null, warnings: [] };
        return view(ref.data);
      },
      async create(lines, ctx) {
        seen.ctx.push(ctx);
        const data = `${SECRET}${++n}`;
        carts.set(data, { lines: [], codes: [] });
        add(data, lines);
        return view(data);
      },
      async addLines(ref, lines, ctx) {
        seen.ctx.push(ctx);
        if (!ref) return adapter.cart.create!(lines, ctx);
        const data = lookup(ref);
        add(data, lines);
        return view(data);
      },
      async updateLines(ref, updates, ctx) {
        seen.ctx.push(ctx);
        const data = lookup(ref);
        for (const u of updates) {
          if (u.quantity > 10)
            throw new CommerceError("out-of-stock", "Only 10 left", {
              lineId: u.id,
              engineCode: "NOT_ENOUGH",
              partial: view(data),
            });
          const line = carts.get(data)!.lines.find(l => l.id === u.id);
          if (line) line.quantity = u.quantity;
        }
        return view(data);
      },
      async removeLines(ref, ids, ctx) {
        seen.ctx.push(ctx);
        const data = lookup(ref);
        const c = carts.get(data)!;
        c.lines = c.lines.filter(l => !ids.includes(l.id));
        return view(data);
      },
      async setDiscountCodes(ref, codes, ctx) {
        seen.ctx.push(ctx);
        const data = lookup(ref);
        carts.get(data)!.codes = codes;
        return view(data);
      },
      async setMarket(ref, _market, ctx) {
        seen.ctx.push(ctx);
        const data = lookup(ref);
        // returns a NEW ref
        const next = `${SECRET}${++n}`;
        carts.set(next, carts.get(data)!);
        carts.delete(data);
        return view(next);
      },
      async checkout(ref, ctx) {
        seen.ctx.push(ctx);
        lookup(ref);
        return { kind: "redirect", url: "https://shop.test/checkout" };
      },
    },
    product: {
      async get(lookup, ctx) {
        seen.ctx.push(ctx);
        if ("slug" in lookup && lookup.slug === "boom")
          throw new Error("internal db password=hunter2");
        return { id: "p1", slug: (lookup as any).slug } as any;
      },
    },
    catalog: {
      async query(_q, ctx) {
        seen.ctx.push(ctx);
        return { items: [], pageInfo: {} } as any;
      },
    },
    customer: {
      async login(_req, ctx) {
        ctx.session?.set("customer", "token-abc", { httpOnly: true });
        return { kind: "redirect", url: "https://auth.test" };
      },
      async completeLogin(params, ctx) {
        seen.ctx.push(ctx);
        return { kind: "done", customer: { id: params.get("code") ?? "?" } };
      },
      async logout() {},
      async get(ctx) {
        return ctx.session?.get("customer") ? { id: "c1" } : null;
      },
    },
  };
  return { adapter, carts, seen };
}

function cookieJar(): SessionStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: k => map.get(k),
    set: (k, v) => void (v === undefined ? map.delete(k) : map.set(k, v)),
  };
}

/** Wires handler + remote through a JSON "wire", recording everything the client receives. */
function setup(options: Partial<CommerceHandlerOptions> = {}) {
  const fake = fakeAdapter();
  const jar = cookieJar();
  const handler = makeCommerceHandler(fake.adapter, {
    allow: "all-cart-and-read",
    session: () => jar,
    ...options,
  });
  const wire: string[] = [];
  const sent: unknown[] = [];
  const transport: CommerceTransport = async (op, payload) => {
    const body = JSON.parse(JSON.stringify(payload));
    sent.push({ op, payload: body });
    try {
      const res = await handler(op, body);
      const json = JSON.stringify(res ?? null);
      wire.push(json);
      return JSON.parse(json);
    } catch (e) {
      const json = JSON.stringify(e);
      wire.push(json);
      throw JSON.parse(json);
    }
  };
  const remote = makeRemoteAdapter(caps, transport, "fake");
  return { ...fake, jar, handler, remote, wire, sent };
}

const market = { country: "US", language: "en" };

describe("makeRemoteAdapter", () => {
  it("only exposes ops the capabilities imply", () => {
    const { remote } = setup();
    expect(checkCapabilities(remote)).toEqual([]);
    expect(remote.cart.setDiscountCodes).toBeTypeOf("function");
    expect(remote.cart.addDiscountCode).toBeUndefined();
    expect(remote.cart.addGiftCard).toBeUndefined();
    expect(remote.cart.setMarket).toBeTypeOf("function");
    expect(remote.cart.attachCustomer).toBeUndefined();
    expect(remote.product.resolveVariant).toBeUndefined();
    expect(remote.catalog.predictive).toBeUndefined();
    expect(remote.catalog.dimensions).toBeTypeOf("function");
    expect(remote.markets).toBeUndefined();
    expect(remote.customer?.completeLogin).toBeTypeOf("function");
    expect(remote.customer?.register).toBeUndefined();
    expect(remote.wishlist).toBeUndefined();

    const full = makeRemoteAdapter(
      {
        ...caps,
        cart: { ...caps.cart, discounts: { mode: "incremental", max: 1 }, giftCards: true },
        product: { ...caps.product, variantResolution: "server" },
        catalog: { ...caps.catalog, predictive: true },
        markets: "list",
        customer: {
          login: ["credentials"],
          register: true,
          cartAssociation: "explicit",
          requiresServer: true,
        },
        wishlist: "native",
      },
      async () => null,
    );
    expect(checkCapabilities(full)).toEqual([]);
    expect(full.cart.addDiscountCode).toBeTypeOf("function");
    expect(full.cart.setDiscountCodes).toBeUndefined();
    expect(full.cart.attachCustomer).toBeTypeOf("function");
    expect(full.markets).toBeDefined();
    expect(full.wishlist).toBeDefined();
    expect(full.customer?.completeLogin).toBeUndefined();

    const noCustomer = makeRemoteAdapter({ ...caps, customer: false }, async () => null);
    expect(noCustomer.customer).toBeUndefined();
    expect(checkCapabilities(noCustomer)).toEqual([]);
  });
});

describe("handler + remote round trip (client-held ref)", () => {
  it("runs a cart flow end to end", async () => {
    const { remote } = setup();
    const created = await remote.cart.create!([{ merchandiseId: "v1", quantity: 1 }], { market });
    expect(created.cart?.totalQuantity).toBe(1);
    expect(created.ref?.data.startsWith(SECRET)).toBe(true);
    const ref = created.ref!;
    const added = await remote.cart.addLines(ref, [{ merchandiseId: "v2", quantity: 2 }], {
      market,
    });
    expect(added.cart?.totalQuantity).toBe(3);
    const lineId = added.cart!.lines[0]!.id;
    const updated = await remote.cart.updateLines(ref, [{ id: lineId, quantity: 4 }], { market });
    expect(updated.cart?.totalQuantity).toBe(6);
    const removed = await remote.cart.removeLines(ref, [lineId], { market });
    expect(removed.cart?.totalQuantity).toBe(2);
    const disc = await remote.cart.setDiscountCodes!(ref, ["SAVE"], { market });
    expect(disc.cart?.discountCodes).toEqual([{ code: "SAVE", applicable: true }]);
    expect(await remote.cart.checkout(ref, { market })).toEqual({
      kind: "redirect",
      url: "https://shop.test/checkout",
    });
    expect(await remote.product.get({ slug: "hat" }, { market })).toEqual({
      id: "p1",
      slug: "hat",
    });
  });

  it("builds ctx server-side and never forwards the signal", async () => {
    const { remote, sent, seen, jar } = setup();
    const controller = new AbortController();
    await remote.product.get(
      { slug: "hat" },
      {
        market: { ...market, evil: "x" } as any,
        signal: controller.signal,
        session: { get: () => "client-forged", set() {} },
      },
    );
    expect(sent).toHaveLength(1);
    const wirePayload = JSON.stringify(sent[0]);
    expect(wirePayload).not.toContain("signal");
    expect(wirePayload).not.toContain("session");
    expect(wirePayload).not.toContain("client-forged");
    const ctx = seen.ctx.at(-1);
    expect(ctx.signal).toBeUndefined();
    expect(ctx.session).toBe(jar);
    expect(ctx.market).toEqual(market);
  });

  it("an aborted signal rejects locally", async () => {
    const { remote } = setup();
    const controller = new AbortController();
    const p = remote.product.get({ slug: "hat" }, { market, signal: controller.signal });
    controller.abort(new Error("cancelled"));
    await expect(p).rejects.toThrow("cancelled");
    await expect(
      remote.product.get({ slug: "hat" }, { market, signal: controller.signal }),
    ).rejects.toThrow();
  });

  it("drops extra client args so a ctx cannot be injected", async () => {
    const { handler, seen, jar } = setup();
    await handler("product.get", {
      args: [{ slug: "a" }, { session: "forged", signal: 1 }],
      market,
    });
    expect(seen.ctx.at(-1)).toEqual({ market, session: jar });
  });

  it("completeLogin sends a string and the server gets URLSearchParams", async () => {
    const { remote, sent } = setup({ allow: ["customer.completeLogin"] });
    const step = await remote.customer!.completeLogin!(new URLSearchParams({ code: "xyz" }), {
      market,
    });
    expect(step).toEqual({ kind: "done", customer: { id: "xyz" } });
    expect((sent[0] as any).payload.args).toEqual(["code=xyz"]);
  });
});

describe("allowlist", () => {
  it("default-denies ops not listed", async () => {
    const { remote, handler } = setup({ allow: ["product.get"] });
    await expect(remote.catalog.query({} as any, { market })).rejects.toMatchObject({
      name: "CommerceError",
      code: "unsupported",
    });
    await expect(remote.cart.get(null, { market })).rejects.toBeInstanceOf(CommerceError);
    await expect(handler("nope.op" as any, { args: [] })).rejects.toMatchObject({
      __commerceError: true,
      code: "unsupported",
    });
    await expect(handler("__proto__.constructor" as any, { args: [] })).rejects.toMatchObject({
      code: "unsupported",
    });
  });

  it('"all-cart-and-read" excludes customer and wishlist ops', async () => {
    const { remote } = setup();
    await expect(
      remote.customer!.login({ kind: "redirect", returnTo: "/" }, { market }),
    ).rejects.toMatchObject({
      code: "unsupported",
    });
    await expect(remote.catalog.query({} as any, { market })).resolves.toBeDefined();
  });

  it("allowed but unimplemented ops are unsupported", async () => {
    const { remote } = setup();
    await expect(remote.catalog.dimensions!({ market })).rejects.toMatchObject({
      code: "unsupported",
    });
  });

  it("runs validators and maps plain throws to invalid-input", async () => {
    const validate = vi.fn((args: unknown[]) => {
      if (typeof (args[0] as any)?.slug !== "string") throw new Error("slug required");
    });
    const { remote, seen } = setup({ validate: { "product.get": validate } });
    await expect(remote.product.get({ id: "x" }, { market })).rejects.toMatchObject({
      code: "invalid-input",
      message: "slug required",
    });
    expect(seen.ctx).toHaveLength(0);
    expect(validate).toHaveBeenCalledWith([{ id: "x" }]);
  });

  it("awaits async validators before calling the adapter", async () => {
    const validate = vi.fn(async (args: unknown[]) => {
      await Promise.resolve();
      if (typeof (args[0] as any)?.slug !== "string") throw new Error("async slug required");
    });
    const { remote, seen } = setup({ validate: { "product.get": validate } });
    await expect(remote.product.get({ id: "x" }, { market })).rejects.toMatchObject({
      code: "invalid-input",
      message: "async slug required",
    });
    expect(seen.ctx).toHaveLength(0);
  });

  it("rejects unknown ops in allow and stateful customer ops without a session", () => {
    const { adapter } = fakeAdapter();
    expect(() => makeCommerceHandler(adapter, { allow: ["not.an.op" as any] })).toThrow(/unknown/i);
    expect(() => makeCommerceHandler(adapter, { allow: ["customer.login"] })).toThrow(/session/);
  });

  it("rejects malformed payloads and refs", async () => {
    const { handler } = setup();
    await expect(handler("product.get", { args: "x" })).rejects.toMatchObject({
      code: "invalid-input",
    });
    await expect(
      handler("product.get", { args: [], market: { country: "US;evil" } }),
    ).rejects.toMatchObject({ code: "invalid-input" });
    await expect(
      handler("product.get", { args: [], market: { country: 1 } }),
    ).rejects.toMatchObject({
      code: "invalid-input",
    });
    await expect(handler("cart.get", { args: [{ data: 1 }] })).rejects.toMatchObject({
      code: "invalid-input",
    });
  });
});

describe("errors", () => {
  it("round trips code, retryable, lineId, engineCode and partial", async () => {
    const { remote } = setup();
    const { ref, cart } = await remote.cart.create!([{ merchandiseId: "v1", quantity: 1 }], {
      market,
    });
    const err = await remote.cart
      .updateLines(ref!, [{ id: cart!.lines[0]!.id, quantity: 99 }], { market })
      .catch(e => e);
    expect(err).toBeInstanceOf(CommerceError);
    expect(err.code).toBe("out-of-stock");
    expect(err.message).toBe("Only 10 left");
    expect(err.retryable).toBe(false);
    expect(err.lineId).toBe(cart!.lines[0]!.id);
    expect(err.engineCode).toBe("NOT_ENOUGH");
    expect(err.partial.cart.totalQuantity).toBe(1);
  });

  it("preserves retryable", async () => {
    const fake = fakeAdapter();
    fake.adapter.catalog.query = async () => {
      throw new CommerceError("throttled", "slow down");
    };
    const handler = makeCommerceHandler(fake.adapter, { allow: ["catalog.query"] });
    const remote = makeRemoteAdapter(caps, (op, p) => handler(op, p));
    await expect(remote.catalog.query({} as any, { market })).rejects.toMatchObject({
      code: "throttled",
      retryable: true,
    });
  });

  it("hides non-CommerceError details unless exposeErrors", async () => {
    const onError = vi.fn();
    const { remote, wire } = setup({ onError });
    const err = await remote.product.get({ slug: "boom" }, { market }).catch(e => e);
    expect(err).toBeInstanceOf(CommerceError);
    expect(err.code).toBe("engine");
    expect(err.message).not.toContain("hunter2");
    expect(wire.join("")).not.toContain("hunter2");
    expect(wire.join("")).not.toContain("stack");
    expect(onError).toHaveBeenCalledOnce();

    const dev = setup({ exposeErrors: true });
    await expect(dev.remote.product.get({ slug: "boom" }, { market })).rejects.toMatchObject({
      code: "engine",
      message: "internal db password=hunter2",
    });
  });

  it("transport failures become retryable transport errors", async () => {
    const remote = makeRemoteAdapter(caps, async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(remote.cart.get(null, { market })).rejects.toMatchObject({
      code: "transport",
      retryable: true,
    });
  });

  it("rehydrates an error marker returned instead of thrown", async () => {
    const remote = makeRemoteAdapter(caps, async () => ({
      __commerceError: true,
      code: "conflict",
      message: "x",
      retryable: false,
    }));
    await expect(remote.cart.get(null, { market })).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("server-managed cart ref", () => {
  const managed = () => {
    const ctx = setup({
      cartRef: {
        get: (s, m) => {
          const raw = s.get(`cart:${m.country}`);
          return raw ? (JSON.parse(raw) as CartRef) : null;
        },
        set: (s, ref, m) =>
          s.set(`cart:${m.country}`, ref ? JSON.stringify(ref) : undefined, { httpOnly: true }),
      },
    });
    return ctx;
  };

  it("never sends the real ref to the client", async () => {
    const { remote, wire, jar, seen, carts } = managed();
    expect((await remote.cart.get(null, { market })).cart).toBeNull();

    const created = await remote.cart.addLines(null, [{ merchandiseId: "v1", quantity: 1 }], {
      market,
    });
    expect(created.ref).toEqual(serverCartRef("fake"));
    expect(jar.get("cart:US")).toContain(SECRET);

    // Client passes the sentinel (or anything); server substitutes the real ref.
    const added = await remote.cart.addLines(created.ref, [{ merchandiseId: "v2", quantity: 1 }], {
      market,
    });
    expect(added.cart?.totalQuantity).toBe(2);
    const forged = { adapter: "fake", v: 1 as const, data: `${SECRET}999` };
    const read = await remote.cart.get(forged, { market });
    expect(read.cart?.totalQuantity).toBe(2);
    expect(seen.refs.every(r => r === null || r.data !== forged.data)).toBe(true);

    const line = read.cart!.lines[0]!;
    await remote.cart.updateLines(read.ref!, [{ id: line.id, quantity: 2 }], { market });
    await remote.cart.setDiscountCodes!(read.ref!, ["X"], { market });
    // setMarket rotates the ref; the new one is stored server-side.
    const before = jar.get("cart:US");
    const moved = await remote.cart.setMarket!(read.ref!, market, { market });
    expect(moved.ref).toEqual(serverCartRef("fake"));
    expect(jar.get("cart:US")).not.toBe(before);
    // partial results inside errors are sanitized too
    const err = await remote.cart
      .updateLines(moved.ref!, [{ id: line.id, quantity: 50 }], { market })
      .catch(e => e);
    expect(err.code).toBe("out-of-stock");
    expect(err.partial.ref).toEqual(serverCartRef("fake"));
    await remote.cart.removeLines(moved.ref!, [line.id], { market });
    await remote.cart.checkout(moved.ref!, { market });

    expect(wire.length).toBeGreaterThan(8);
    for (const json of wire) expect(json).not.toContain(SECRET);
    for (const data of carts.keys()) for (const json of wire) expect(json).not.toContain(data);
  });

  it("scopes refs by market and reports cart-gone without one", async () => {
    const { remote, jar } = managed();
    await remote.cart.addLines(null, [{ merchandiseId: "v1", quantity: 1 }], { market });
    const ca = { country: "CA" };
    expect((await remote.cart.get(serverCartRef("fake"), { market: ca })).cart).toBeNull();
    await expect(remote.cart.checkout(serverCartRef("fake"), { market: ca })).rejects.toMatchObject(
      {
        code: "cart-gone",
      },
    );
    expect(jar.get("cart:CA")).toBeUndefined();
  });

  it("clears the stored ref when the cart is gone", async () => {
    const { remote, jar, carts } = managed();
    await remote.cart.addLines(null, [{ merchandiseId: "v1", quantity: 1 }], { market });
    carts.clear();
    const res = await remote.cart.get(serverCartRef("fake"), { market });
    expect(res).toEqual({ cart: null, ref: null, warnings: [] });
    expect(jar.get("cart:US")).toBeUndefined();
  });

  it("moves managed ref across markets on setMarket and clears source scope", async () => {
    const { remote, jar } = managed();
    const created = await remote.cart.addLines(null, [{ merchandiseId: "v1", quantity: 1 }], {
      market,
    });
    expect(jar.get("cart:US")).toContain(SECRET);
    const ca = { country: "CA" };
    const moved = await remote.cart.setMarket!(created.ref!, ca, { market });
    expect(moved.ref).toEqual(serverCartRef("fake"));
    expect(jar.get("cart:CA")).toContain(SECRET);
    expect(jar.get("cart:US")).toBeUndefined();
  });

  it("clears the stored ref when a mutation throws cart-gone", async () => {
    const { remote, jar, carts } = managed();
    await remote.cart.addLines(null, [{ merchandiseId: "v1", quantity: 1 }], { market });
    expect(jar.get("cart:US")).toContain(SECRET);
    carts.clear();
    await expect(remote.cart.checkout(serverCartRef("fake"), { market })).rejects.toMatchObject({
      code: "cart-gone",
    });
    expect(jar.get("cart:US")).toBeUndefined();
  });

  it("requires a session", () => {
    const { adapter } = fakeAdapter();
    expect(() =>
      makeCommerceHandler(adapter, {
        allow: "all-cart-and-read",
        cartRef: { get: () => null, set() {} },
      }),
    ).toThrow(/session/);
  });
});

// ---------------------------------------------------------------------------
// The shared memory adapter behind the handler, over a JSON wire
// ---------------------------------------------------------------------------

/** A transport that serializes both ways (like a server function), recording every response. */
function jsonWire(handler: ReturnType<typeof makeCommerceHandler>) {
  const responses: string[] = [];
  const transport: CommerceTransport = async (op, payload) => {
    const body = JSON.parse(JSON.stringify(payload));
    try {
      const json = JSON.stringify((await handler(op, body)) ?? null);
      responses.push(json);
      return JSON.parse(json);
    } catch (e) {
      const json = JSON.stringify(e);
      responses.push(json);
      throw JSON.parse(json);
    }
  };
  return { transport, responses };
}

/** Memory adapter → handler (one cookie jar per client) → JSON wire → remote adapter. */
function memoryRemote(
  o: MemoryAdapterOptions = {},
  handlerOptions: Partial<CommerceHandlerOptions> = {},
) {
  const memory = makeMemoryAdapter(o);
  const jar = cookieJar();
  const handler = makeCommerceHandler(memory, {
    allow: COMMERCE_OPS,
    session: () => jar,
    ...handlerOptions,
  });
  const wire = jsonWire(handler);
  const remote = makeRemoteAdapter(memory.capabilities, wire.transport, memory.name);
  return { memory, jar, handler, remote, responses: wire.responses };
}

const memoryFixtures: ConformanceFixtures = {
  market: { country: "US", currencyCode: "USD" },
  merchandiseIds: ["var_classic_tee_s_black", "var_cap_red"],
  product: { slug: "classic-tee", id: "prod_classic_tee" },
  discountCodes: { valid: "SAVE10", invalid: "EXPIRED" },
  collection: "all",
  pageSize: 2,
};

runAdapterConformance("remote → handler → memory", () => memoryRemote().remote, memoryFixtures, {
  describe,
  it,
  expect,
});

runAdapterConformance(
  "remote → handler → memory (session identity, versioned, offset)",
  () =>
    memoryRemote({
      reportsWarnings: false,
      capabilities: {
        cart: {
          identity: "session",
          createEmpty: false,
          discounts: { mode: "incremental", max: 1 },
          giftCards: false,
          lineMerge: "separate",
          zeroQuantity: "rejects",
          concurrency: "versioned",
          marketSwitch: "replace",
          checkout: "app",
        },
        catalog: { pagination: "offset", total: "exact", facets: "none", predictive: false },
      },
    }).remote,
  { ...memoryFixtures, collection: "apparel" },
  { describe, it, expect },
);

describe("handler + remote over the memory adapter", () => {
  const US: Market = { country: "US", currencyCode: "USD" };

  it("passes every money field and error through the wire intact", async () => {
    const { remote, memory } = memoryRemote();
    const r = await remote.cart.create!([{ merchandiseId: "var_socks_m", quantity: 3 }], {
      market: { currencyCode: "EUR" },
    });
    expect(r.cart!.totals.merchandiseSubtotal).toEqual({ amount: "23.46", currencyCode: "EUR" });
    expect(memory.state.calls.at(-1)).toMatchObject({ op: "cart.create" });

    const err = await remote.cart
      .updateLines({ ...r.ref!, data: "nope?key=x" }, [{ id: "l", quantity: 1 }], { market: US })
      .catch(e => e);
    expect(err).toBeInstanceOf(CommerceError);
    expect(err.code).toBe("cart-gone");
  });

  it("drives a cart session through the remote adapter", async () => {
    const { remote, memory } = memoryRemote();
    const storage = memoryCartRefStorage();
    const session = makeCartSession(remote, { storage, market: () => US });
    const added = await session.add([{ merchandiseId: "var_cap_red", quantity: 1 }]);
    expect(added.cart?.totalQuantity).toBe(1);
    const id = added.cart!.lines[0]!.id;
    const updated = await session.update([{ id, quantity: 2 }]);
    expect(updated.cart?.totalQuantity).toBe(2);
    const disc = await session.applyDiscount("SAVE10");
    expect(disc.cart?.discountCodes.some(d => d.code === "SAVE10" && d.applicable)).toBe(true);
    expect(await session.checkout()).toMatchObject({ kind: "redirect" });
    // Client-held ref mode: the real ref is stored on the client.
    expect(storage.get(marketScope(US))?.data).toContain("?key=");
    expect(memory.state.carts.size).toBe(1);
    session.dispose();
  });

  describe("server-managed cart ref", () => {
    const managedRemote = (o: MemoryAdapterOptions = {}) =>
      memoryRemote(o, {
        cartRef: {
          get: (s, m) => {
            const raw = s.get(`cart:${marketScope(m)}`);
            return raw ? (JSON.parse(raw) as CartRef) : null;
          },
          set: (s, ref, m) =>
            s.set(`cart:${marketScope(m)}`, ref ? JSON.stringify(ref) : undefined, {
              httpOnly: true,
            }),
        },
      });

    /** Every stored ref, plus the engine-side secrets, must be absent from every response. */
    const expectNoRefData = (
      responses: string[],
      jar: ReturnType<typeof cookieJar>,
      memory: ReturnType<typeof makeMemoryAdapter>,
      seenRefs: string[],
    ) => {
      expect(responses.length).toBeGreaterThan(0);
      const secrets = [...memory.state.carts.values()].map(c => c.secret);
      for (const json of responses) {
        expect(json).not.toContain("?key=");
        for (const data of seenRefs) expect(json).not.toContain(data);
        for (const secret of secrets) expect(json).not.toContain(secret);
        const parsed = JSON.parse(json);
        if (parsed && typeof parsed === "object" && "ref" in parsed && parsed.ref)
          expect(parsed.ref).toEqual(serverCartRef("memory"));
      }
      for (const raw of jar.map.values()) expect(responses.join("\n")).not.toContain(raw);
    };

    it("a full cart session flow never receives ref.data", async () => {
      const { remote, memory, jar, responses } = managedRemote();
      const seenRefs: string[] = [];
      const record = () => {
        for (const [k, v] of jar.map) if (k.startsWith("cart:")) seenRefs.push(JSON.parse(v).data);
      };
      const storage = memoryCartRefStorage();
      const session = makeCartSession(remote, { storage, market: () => US });

      expect(await session.load()).toBeNull();
      const added = await session.add([{ merchandiseId: "var_classic_tee_s_black", quantity: 1 }]);
      record();
      expect(added.cart?.totalQuantity).toBe(1);
      await session.add([{ merchandiseId: "var_cap_red", quantity: 1 }]);
      const line = (await session.load({ fresh: true }))!.lines[0]!;
      await session.update([{ id: line.id, quantity: 3 }]);
      await session.applyDiscount("SAVE10");
      await session.removeDiscount("SAVE10");
      const removed = await session.remove([line.id]);
      expect(removed.cart?.totalQuantity).toBe(1);
      expect(await session.checkout()).toMatchObject({ kind: "redirect" });
      record();

      // The client only ever stores the sentinel; the real ref lives in the (httpOnly) jar.
      expect(storage.get(marketScope(US))).toEqual(serverCartRef("memory"));
      expect(seenRefs.length).toBeGreaterThan(0);
      expect(seenRefs.every(d => d.includes("?key="))).toBe(true);
      expectNoRefData(responses, jar, memory, seenRefs);
      session.dispose();
    });

    it("a market switch rotates the stored ref without exposing it", async () => {
      const { remote, memory, jar, responses } = managedRemote({
        capabilities: { cart: { marketSwitch: "replace" } },
      });
      const CA: Market = { country: "CA", currencyCode: "CAD" };
      let market = US;
      const session = makeCartSession(remote, {
        storage: memoryCartRefStorage(),
        market: () => market,
      });
      await session.add([{ merchandiseId: "var_cap_red", quantity: 2 }]);
      const usRef = jar.get(`cart:${marketScope(US)}`)!;
      expect(usRef).toBeTruthy();
      const moved = await session.setMarket(CA);
      market = CA;
      expect(moved.cart?.currencyCode).toBe("CAD");
      const caRef = jar.get(`cart:${marketScope(CA)}`)!;
      expect(caRef).toBeTruthy();
      expect(caRef).not.toBe(usRef);
      expect((await session.load({ fresh: true }))?.totalQuantity).toBe(2);
      expectNoRefData(responses, jar, memory, [JSON.parse(usRef).data, JSON.parse(caRef).data]);
      session.dispose();
    });

    it("error partials are sanitized too", async () => {
      const { remote, memory, jar, responses } = managedRemote({
        stock: "partial",
        clampQuantity: 5,
      });
      const added = await remote.cart.addLines(
        null,
        [{ merchandiseId: "var_cap_red", quantity: 1 }],
        {
          market: US,
        },
      );
      expect(added.ref).toEqual(serverCartRef("memory"));
      const err = await remote.cart
        .updateLines(added.ref!, [{ id: added.cart!.lines[0]!.id, quantity: 9 }], { market: US })
        .catch(e => e);
      expect(err).toBeInstanceOf(CommerceError);
      expect(err.code).toBe("out-of-stock");
      expect(err.partial?.ref).toEqual(serverCartRef("memory"));
      expectNoRefData(responses, jar, memory, [
        JSON.parse(jar.get(`cart:${marketScope(US)}`)!).data,
      ]);
    });
  });
});
