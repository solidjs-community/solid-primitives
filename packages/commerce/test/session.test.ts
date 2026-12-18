import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionStore } from "../src/adapter.ts";
import { CommerceError, isCommerceError } from "../src/errors.ts";
import { makeCartSession } from "../src/cart/session.ts";
import {
  cookieCartRefStorage,
  localCartRefStorage,
  marketScope,
  memoryCartRefStorage,
  parseCartRef,
  scopeHash,
  serverManagedCartRef,
} from "../src/cart/storage.ts";
import { makeMemoryAdapter, type MemoryAdapterOptions } from "../src/testing/index.ts";
import type { Market } from "../src/types.ts";

const US: Market = { country: "US", language: "en", currencyCode: "USD" };
const CA: Market = { country: "CA", language: "en", currencyCode: "CAD" };

const TEE = "var_classic_tee_s_black";
const TEE_M = "var_classic_tee_m_black";
const HOODIE_M = "var_hoodie_m_grey"; // stock 3
const CAP = "var_cap_red";
const UNAVAILABLE = "var_classic_tee_l_white";

const sessionStore = (): SessionStore => {
  const m = new Map<string, string>();
  return { get: k => m.get(k), set: (k, v) => void (v === undefined ? m.delete(k) : m.set(k, v)) };
};

function setup(o: MemoryAdapterOptions = {}, initial: Market = US, session?: SessionStore) {
  const adapter = makeMemoryAdapter(o);
  const storage = memoryCartRefStorage();
  let market = initial;
  const cart = makeCartSession(adapter, { storage, market: () => market, session });
  const ref = (m: Market = market) => storage.get(marketScope(m));
  return {
    adapter,
    state: adapter.state,
    storage,
    cart,
    ref,
    switchTo: (m: Market) => (market = m),
  };
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

describe("makeCartSession: basics", () => {
  it("creates lazily on the first add (createEmpty) and persists the ref under the market scope", async () => {
    const { cart, state, ref } = setup();
    expect(await cart.load()).toBeNull();
    expect(state.count("cart.get")).toBe(0); // no ref → no network

    const r1 = await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    expect(state.count("cart.create")).toBe(1);
    expect(state.count("cart.addLines")).toBe(0);
    expect(r1.cart!.lines).toHaveLength(1);
    expect(r1.warnings).toEqual([]);
    expect(ref()).toMatchObject({ adapter: "memory", v: 1 });

    await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    expect(state.count("cart.addLines")).toBe(1);
    expect(cart.peek()!.lines[0]!.quantity).toBe(2);
  });

  it("never exposes the ref in results", async () => {
    const { cart, ref } = setup();
    const r = await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    const secret = ref()!.data;
    expect(JSON.stringify(r)).not.toContain(secret);
    expect(JSON.stringify(cart.peek())).not.toContain(secret);
    expect(r.cart!.publicId).not.toContain(secret);
  });

  it("load serves the snapshot primed by the last mutation once, then fetches", async () => {
    const { cart, state } = setup();
    await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    const gets = state.count("cart.get");
    const primed = await cart.load();
    expect(primed!.lines).toHaveLength(1);
    expect(state.count("cart.get")).toBe(gets);
    await cart.load();
    expect(state.count("cart.get")).toBe(gets + 1);
    await cart.load({ fresh: true });
    expect(state.count("cart.get")).toBe(gets + 2);
  });

  it("passes the market and session store to every op", async () => {
    const session = sessionStore();
    const seen: unknown[] = [];
    const { cart } = setup(
      {
        faults: (op, args) => {
          seen.push([op, args[args.length - 1]]);
          return undefined;
        },
      },
      CA,
      session,
    );
    await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    await cart.load({ fresh: true });
    for (const [, ctx] of seen as [string, any][]) {
      expect(ctx.market).toEqual(CA);
      expect(ctx.session).toBe(session);
    }
    expect(cart.peek()!.currencyCode).toBe("CAD");
  });

  it("rejects invalid adds without touching the adapter, and keeps the queue alive after errors", async () => {
    const { cart, state } = setup();
    await expect(cart.add([])).rejects.toMatchObject({ code: "invalid-input" });
    await expect(cart.add([{ merchandiseId: TEE, quantity: 0 }])).rejects.toMatchObject({
      code: "invalid-input",
    });
    expect(state.calls).toHaveLength(0);
    await expect(cart.add([{ merchandiseId: "nope", quantity: 1 }])).rejects.toMatchObject({
      code: "invalid-input",
    });
    const ok = await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    expect(ok.cart!.lines).toHaveLength(1);
  });

  it("removes lines", async () => {
    const { cart } = setup();
    const r = await cart.add([
      { merchandiseId: TEE, quantity: 1 },
      { merchandiseId: CAP, quantity: 1 },
    ]);
    const capLine = r.cart!.lines.find(l => l.merchandiseId === CAP)!;
    const after = await cart.remove([capLine.id]);
    expect(after.cart!.lines.map(l => l.merchandiseId)).toEqual([TEE]);
  });

  it("notifies subscribers when peek changes", async () => {
    const { cart } = setup();
    const seen: (number | null)[] = [];
    const off = cart.subscribe(c => seen.push(c ? c.totalQuantity : null));
    await cart.add([{ merchandiseId: TEE, quantity: 2 }]);
    off();
    await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    expect(seen).toEqual([2]);
  });

  it("dispose rejects queued and later operations", async () => {
    const { cart } = setup({ latency: 5 });
    const first = cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    const queued = cart.add([{ merchandiseId: CAP, quantity: 1 }]);
    await sleep(0);
    cart.dispose();
    await expect(queued).rejects.toMatchObject({ code: "disposed" });
    await first.catch(() => {});
    await expect(cart.add([{ merchandiseId: TEE, quantity: 1 }])).rejects.toMatchObject({
      code: "disposed",
    });
    await expect(cart.update([{ id: "x", quantity: 1 }])).rejects.toMatchObject({
      code: "disposed",
    });
    await expect(cart.checkout()).rejects.toMatchObject({ code: "disposed" });
  });
});

describe("makeCartSession: capability permutations", () => {
  it("createEmpty:false + identity:session creates via addLines(null) and persists every rotated ref", async () => {
    const { cart, state, ref, adapter } = setup({
      capabilities: { cart: { createEmpty: false, identity: "session" } },
    });
    expect(adapter.cart.create).toBeUndefined();
    await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    expect(state.count("cart.addLines")).toBe(1);
    expect(state.calls[0]!.args[0]).toBeNull();
    const r1 = ref()!;
    expect(r1.data.startsWith("session:")).toBe(true);

    const line = cart.peek()!.lines[0]!;
    await cart.update([{ id: line.id, quantity: 2 }]);
    const r2 = ref()!;
    expect(r2.data).not.toBe(r1.data);
    // The old token was rotated away; only the persisted one works.
    expect((await adapter.cart.get(r1, { market: US })).cart).toBeNull();

    await cart.add([{ merchandiseId: CAP, quantity: 1 }]);
    expect(ref()!.data).not.toBe(r2.data);
    expect((await cart.load({ fresh: true }))!.totalQuantity).toBe(3);
    expect(state.carts.size).toBe(1);
  });

  describe("discounts", () => {
    it("replace mode sends the full code list", async () => {
      const { cart, state } = setup({
        capabilities: { cart: { discounts: { mode: "replace", max: 5 } } },
      });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      await cart.applyDiscount("SAVE10");
      const r = await cart.applyDiscount("SAVE20");
      expect(state.calls.filter(c => c.op === "cart.setDiscountCodes").map(c => c.args[1])).toEqual(
        [["SAVE10"], ["SAVE10", "SAVE20"]],
      );
      expect(r.cart!.discountCodes).toEqual([
        { code: "SAVE10", applicable: true },
        { code: "SAVE20", applicable: true },
      ]);
      expect(r.warnings).toEqual([]);
      const again = await cart.applyDiscount("save10");
      expect(state.calls.at(-1)!.args[1]).toEqual(["SAVE10", "SAVE20"]);
      expect(again.warnings).toEqual([]);

      const removed = await cart.removeDiscount("save10");
      expect(state.calls.at(-1)!.args[1]).toEqual(["SAVE20"]);
      expect(removed.cart!.discountCodes.map(d => d.code)).toEqual(["SAVE20"]);
    });

    it("replace mode with max 1 replaces the code and warns discount-replaced", async () => {
      const { cart, state } = setup({
        capabilities: { cart: { discounts: { mode: "replace", max: 1 } } },
      });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      await cart.applyDiscount("SAVE10");
      const r = await cart.applyDiscount("SAVE20");
      expect(state.calls.at(-1)).toEqual({
        op: "cart.setDiscountCodes",
        args: [expect.anything(), ["SAVE20"]],
      });
      expect(r.cart!.discountCodes.map(d => d.code)).toEqual(["SAVE20"]);
      expect(r.warnings).toEqual([
        expect.objectContaining({ code: "discount-replaced", discountCode: "SAVE10" }),
      ]);
    });

    it("incremental mode adds one code at a time and removes the old one first when max is 1", async () => {
      const { cart, state } = setup({
        capabilities: { cart: { discounts: { mode: "incremental", max: 1 } } },
      });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const r1 = await cart.applyDiscount("SAVE10");
      expect(r1.warnings).toEqual([]);
      const r2 = await cart.applyDiscount("SAVE20");
      const ops = state.calls.map(c => c.op).filter(op => op.includes("Discount"));
      expect(ops).toEqual([
        "cart.addDiscountCode",
        "cart.removeDiscountCode",
        "cart.addDiscountCode",
      ]);
      expect(r2.cart!.discountCodes.map(d => d.code)).toEqual(["SAVE20"]);
      expect(r2.warnings).toEqual([
        expect.objectContaining({ code: "discount-replaced", discountCode: "SAVE10" }),
      ]);

      const removed = await cart.removeDiscount("SAVE20");
      expect(state.calls.at(-1)!.op).toBe("cart.removeDiscountCode");
      expect(removed.cart!.discountCodes).toEqual([]);
    });

    it("incremental mode with room keeps existing codes", async () => {
      const { cart, state } = setup({
        capabilities: { cart: { discounts: { mode: "incremental", max: 3 } } },
      });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      await cart.applyDiscount("SAVE10");
      const r = await cart.applyDiscount("SAVE20");
      expect(state.count("cart.removeDiscountCode")).toBe(0);
      expect(r.cart!.discountCodes.map(d => d.code)).toEqual(["SAVE10", "SAVE20"]);
      expect(r.warnings).toEqual([]);
    });

    it("detects silently rejected codes (incremental engine that reports nothing)", async () => {
      const { cart } = setup({
        reportsWarnings: false,
        capabilities: { cart: { discounts: { mode: "incremental", max: 1 } } },
      });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const r = await cart.applyDiscount("BOGUS");
      expect(r.cart!.discountCodes).toEqual([]);
      expect(r.warnings).toEqual([
        expect.objectContaining({ code: "discount-not-applicable", discountCode: "BOGUS" }),
      ]);
    });

    it("detects applicable:false codes, and dedupes against the adapter's own warning", async () => {
      for (const reportsWarnings of [false, true]) {
        const { cart } = setup({ reportsWarnings });
        await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
        const r = await cart.applyDiscount("EXPIRED");
        expect(r.cart!.discountCodes).toEqual([
          expect.objectContaining({ code: "EXPIRED", applicable: false }),
        ]);
        expect(r.warnings.filter(w => w.code === "discount-not-applicable")).toHaveLength(1);
      }
    });

    it("throws unsupported when the engine has no discounts, and cart-gone without a cart", async () => {
      const none = setup({ capabilities: { cart: { discounts: { mode: "replace", max: 0 } } } });
      await none.cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      await expect(none.cart.applyDiscount("SAVE10")).rejects.toMatchObject({
        code: "unsupported",
      });
      const empty = setup();
      await expect(empty.cart.applyDiscount("SAVE10")).rejects.toMatchObject({ code: "cart-gone" });
    });
  });

  describe("zeroQuantity", () => {
    it('"rejects" maps quantity 0 to removeLines', async () => {
      const { cart, state } = setup({ capabilities: { cart: { zeroQuantity: "rejects" } } });
      const r = await cart.add([
        { merchandiseId: TEE, quantity: 1 },
        { merchandiseId: CAP, quantity: 1 },
      ]);
      const [tee, cap] = r.cart!.lines;
      const out = await cart.update([
        { id: tee!.id, quantity: 0 },
        { id: cap!.id, quantity: 4 },
      ]);
      expect(state.calls.find(c => c.op === "cart.removeLines")!.args[1]).toEqual([tee!.id]);
      expect(state.calls.find(c => c.op === "cart.updateLines")!.args[1]).toEqual([
        { id: cap!.id, quantity: 4 },
      ]);
      expect(out.cart!.lines.map(l => [l.merchandiseId, l.quantity])).toEqual([[CAP, 4]]);
      expect(out.warnings).toEqual([]);
    });

    it('the engine itself throws on quantity 0 when "rejects" (so the mapping matters)', async () => {
      const { adapter, cart, ref } = setup({ capabilities: { cart: { zeroQuantity: "rejects" } } });
      const r = await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      await expect(
        adapter.cart.updateLines(ref()!, [{ id: r.cart!.lines[0]!.id, quantity: 0 }], {
          market: US,
        }),
      ).rejects.toMatchObject({ code: "invalid-input" });
    });

    it('"removes" passes quantity 0 through', async () => {
      const { cart, state } = setup({ capabilities: { cart: { zeroQuantity: "removes" } } });
      const r = await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const out = await cart.update([{ id: r.cart!.lines[0]!.id, quantity: 0 }]);
      expect(state.count("cart.removeLines")).toBe(0);
      expect(state.calls.at(-1)!.args[1]).toEqual([{ id: r.cart!.lines[0]!.id, quantity: 0 }]);
      expect(out.cart!.lines).toEqual([]);
    });
  });

  describe("versioned concurrency", () => {
    it("refetches and retries once after a conflict from a concurrent modification", async () => {
      const { cart, state } = setup({ capabilities: { cart: { concurrency: "versioned" } } });
      const r = await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      state.touchCart(); // another client bumped the version
      const gets = state.count("cart.get");
      const out = await cart.update([{ id: r.cart!.lines[0]!.id, quantity: 2 }]);
      expect(out.cart!.lines[0]!.quantity).toBe(2);
      expect(state.count("cart.updateLines")).toBe(2);
      expect(state.count("cart.get")).toBe(gets + 1);
    });

    it("retries an injected conflict only once", async () => {
      let conflicts = 0;
      const { cart, state } = setup({
        capabilities: { cart: { concurrency: "versioned" } },
        faults: op =>
          op === "cart.addLines" && conflicts++ < 5
            ? new CommerceError("conflict", "injected")
            : undefined,
      });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      await expect(cart.add([{ merchandiseId: CAP, quantity: 1 }])).rejects.toMatchObject({
        code: "conflict",
      });
      expect(state.count("cart.addLines")).toBe(2);
    });

    it("an injected conflict on the first attempt succeeds on retry", async () => {
      let n = 0;
      const { cart, state } = setup({
        capabilities: { cart: { concurrency: "versioned" } },
        faults: op =>
          op === "cart.addLines" && n++ === 0
            ? new CommerceError("conflict", "injected")
            : undefined,
      });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const r = await cart.add([{ merchandiseId: CAP, quantity: 1 }]);
      expect(r.cart!.lines).toHaveLength(2);
      expect(state.count("cart.addLines")).toBe(2);
    });

    it("does not retry conflicts on last-write-wins engines", async () => {
      const { cart, state } = setup({
        faults: op =>
          op === "cart.addLines" ? new CommerceError("conflict", "injected") : undefined,
      });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      await expect(cart.add([{ merchandiseId: CAP, quantity: 1 }])).rejects.toMatchObject({
        code: "conflict",
      });
      expect(state.count("cart.addLines")).toBe(1);
    });
  });

  describe("markets", () => {
    it('"replace" creates a new cart in the new market, replays lines and warns about lost discounts and lines', async () => {
      const { cart, state, ref, switchTo } = setup({
        capabilities: { cart: { marketSwitch: "replace" } },
        // The cap cannot be sold in Canada.
        faults: (op, args) => {
          const ctx = args[args.length - 1] as { market: Market };
          const lines = (
            op === "cart.create" ? args[0] : op === "cart.addLines" ? args[1] : []
          ) as {
            merchandiseId: string;
          }[];
          return ctx.market.country === "CA" && lines.some(l => l.merchandiseId === CAP)
            ? new CommerceError("unavailable-in-market", "Not sold in CA")
            : undefined;
        },
      });
      await cart.add([
        { merchandiseId: TEE, quantity: 2, attributes: { gift: "yes" } },
        { merchandiseId: CAP, quantity: 1 },
      ]);
      await cart.applyDiscount("SAVE10");
      const usRef = ref(US)!;
      const usCart = cart.peek()!;

      const r = await cart.setMarket(CA);
      switchTo(CA);
      expect(r.cart!.currencyCode).toBe("CAD");
      expect(r.cart!.publicId).not.toBe(usCart.publicId);
      expect(r.cart!.lines.map(l => [l.merchandiseId, l.quantity, l.attributes])).toEqual([
        [TEE, 2, { gift: "yes" }],
      ]);
      expect(r.cart!.discountCodes).toEqual([]);
      const codes = r.warnings.map(w => w.code);
      expect(codes).toContain("line-not-replayed");
      expect(codes).toContain("discounts-dropped");
      expect(r.warnings.find(w => w.code === "discounts-dropped")!.message).toContain("SAVE10");
      expect(r.warnings.filter(w => w.code === "line-not-replayed")).toHaveLength(1);

      // Old ref stays under the old scope; the new one is stored under the new scope.
      expect(ref(US)).toEqual(usRef);
      expect(ref(CA)).not.toEqual(usRef);
      expect(state.carts.size).toBe(2);
      expect(cart.peek()).toEqual(r.cart);

      // Switching back replays the current lines into a fresh cart; the original US cart is abandoned.
      const back = await cart.setMarket(US);
      switchTo(US);
      expect(back.cart!.currencyCode).toBe("USD");
      expect(back.cart!.lines.map(l => l.merchandiseId)).toEqual([TEE]);
      expect(back.warnings.map(w => w.code)).not.toContain("discounts-dropped");
    });

    it('"replace" reports quantities the new cart silently clamped', async () => {
      const { cart, state } = setup({
        capabilities: { cart: { marketSwitch: "replace" } },
        clampQuantity: 2,
        silentClamp: true,
      });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      state.onlyCart()!.lines[0]!.quantity = 5; // the old market allowed more
      await cart.load({ fresh: true });
      const r = await cart.setMarket(CA);
      expect(r.cart!.lines[0]!.quantity).toBe(2);
      expect(r.warnings).toEqual([
        expect.objectContaining({ code: "quantity-adjusted", requested: 5, actual: 2 }),
      ]);
    });

    it('"in-place" moves the cart and re-keys its (new) ref to the new scope', async () => {
      const { cart, ref, switchTo, state } = setup();
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const before = ref(US)!;
      const r = await cart.setMarket(CA);
      switchTo(CA);
      expect(state.count("cart.setMarket")).toBe(1);
      expect(r.cart!.currencyCode).toBe("CAD");
      expect(r.warnings).toEqual([]);
      expect(ref(US)).toBeNull();
      expect(ref(CA)).toBeTruthy();
      expect(ref(CA)!.data).not.toBe(before.data); // engine issued a new credential
      expect((await cart.load({ fresh: true }))!.publicId).toBe(r.cart!.publicId);
    });

    it('"in-place" warns currency-fallback once and discounts-dropped when the engine drops codes', async () => {
      const { cart } = setup({ capabilities: { cart: { marketSwitchDropsDiscounts: true } } });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      await cart.applyDiscount("SAVE10");
      const r = await cart.setMarket({ country: "JP", currencyCode: "JPY" });
      expect(r.cart!.currencyCode).toBe("USD");
      expect(r.warnings.filter(w => w.code === "currency-fallback")).toHaveLength(1);
      expect(r.warnings.filter(w => w.code === "discounts-dropped")).toHaveLength(1);
    });

    it('"none" only re-keys: each market has its own cart', async () => {
      const { cart, switchTo, state } = setup({ capabilities: { cart: { marketSwitch: "none" } } });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const r = await cart.setMarket(CA);
      switchTo(CA);
      expect(r.cart).toBeNull();
      expect(state.count("cart.create")).toBe(1);
      await cart.add([{ merchandiseId: CAP, quantity: 1 }]);
      const back = await cart.setMarket(US);
      switchTo(US);
      expect(back.cart!.lines.map(l => l.merchandiseId)).toEqual([TEE]);
      expect(state.carts.size).toBe(2);
    });
  });

  describe("partial results", () => {
    it("adopts a partial result on create instead of throwing", async () => {
      const { cart, ref } = setup({ stock: "partial" });
      const r = await cart.add([{ merchandiseId: HOODIE_M, quantity: 5 }]);
      expect(r.cart!.lines[0]!.quantity).toBe(3);
      expect(r.warnings).toEqual([
        expect.objectContaining({ code: "out-of-stock", lineId: r.cart!.lines[0]!.id }),
        expect.objectContaining({ code: "quantity-adjusted", requested: 5, actual: 3 }),
      ]);
      expect(ref()).toBeTruthy();
      expect(cart.peek()!.lines[0]!.quantity).toBe(3);
    });

    it("adopts a partial result on an existing cart", async () => {
      const { cart } = setup({ stock: "partial" });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const r = await cart.add([
        { merchandiseId: HOODIE_M, quantity: 4 },
        { merchandiseId: CAP, quantity: 1 },
      ]);
      expect(r.cart!.lines.map(l => [l.merchandiseId, l.quantity])).toEqual([
        [TEE, 1],
        [HOODIE_M, 3],
        [CAP, 1],
      ]);
      expect(r.warnings.map(w => w.code)).toContain("out-of-stock");
    });

    it("errors without a partial result are thrown", async () => {
      const { cart } = setup({ stock: "error" });
      await expect(cart.add([{ merchandiseId: HOODIE_M, quantity: 5 }])).rejects.toMatchObject({
        code: "out-of-stock",
      });
      await expect(cart.add([{ merchandiseId: UNAVAILABLE, quantity: 1 }])).rejects.toBeInstanceOf(
        CommerceError,
      );
    });
  });

  describe("silent clamps", () => {
    it("reports quantity-adjusted via reconcileWarnings when the engine says nothing", async () => {
      const { cart } = setup({ clampQuantity: 2, silentClamp: true });
      const r = await cart.add([{ merchandiseId: TEE, quantity: 5 }]);
      expect(r.cart!.lines[0]!.quantity).toBe(2);
      expect(r.warnings).toEqual([
        expect.objectContaining({
          code: "quantity-adjusted",
          requested: 5,
          actual: 2,
          lineId: r.cart!.lines[0]!.id,
        }),
      ]);
      const u = await cart.update([{ id: r.cart!.lines[0]!.id, quantity: 4 }]);
      expect(u.warnings).toEqual([
        expect.objectContaining({ code: "quantity-adjusted", requested: 4, actual: 2 }),
      ]);
      const merged = await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      expect(merged.warnings).toEqual([
        expect.objectContaining({ code: "quantity-adjusted", requested: 1, actual: 0 }),
      ]);
    });

    it("does not duplicate a clamp the engine reported", async () => {
      const { cart } = setup({ clampQuantity: 2 });
      const r = await cart.add([{ merchandiseId: TEE, quantity: 5 }]);
      expect(r.warnings.filter(w => w.code === "quantity-adjusted")).toHaveLength(1);
    });
  });

  describe("cart-gone recovery", () => {
    it("a gone cart on add clears the ref and creates a new cart once", async () => {
      const { cart, state, ref } = setup();
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const old = ref()!;
      state.expireCart();
      const r = await cart.add([{ merchandiseId: CAP, quantity: 1 }]);
      expect(r.cart!.lines.map(l => l.merchandiseId)).toEqual([CAP]);
      expect(ref()!.data).not.toBe(old.data);
      expect(state.count("cart.create")).toBe(2);
    });

    it("works the same for engines that create on add", async () => {
      const { cart, state } = setup({
        capabilities: { cart: { createEmpty: false, identity: "session" } },
      });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      state.expireCart();
      const r = await cart.add([{ merchandiseId: CAP, quantity: 1 }]);
      expect(r.cart!.lines.map(l => l.merchandiseId)).toEqual([CAP]);
      expect(
        state.calls.filter(c => c.op === "cart.addLines").map(c => c.args[0] === null),
      ).toEqual([true, false, true]);
    });

    it("non-add mutations on a gone cart clear the ref, null peek(), and throw cart-gone", async () => {
      const { cart, state, ref } = setup();
      const r = await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      state.expireCart();
      await expect(cart.update([{ id: r.cart!.lines[0]!.id, quantity: 3 }])).rejects.toSatisfy(e =>
        isCommerceError(e, "cart-gone"),
      );
      expect(ref()).toBeNull();
      expect(cart.peek()).toBeNull();
    });

    it("load() with a stored ref for a gone cart clears it", async () => {
      const { cart, state, ref } = setup();
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      state.expireCart();
      expect(await cart.load({ fresh: true })).toBeNull();
      expect(ref()).toBeNull();
      expect(cart.peek()).toBeNull();
    });
  });

  describe("queue", () => {
    it("coalesces 10 rapid updates of one line into one adapter call", async () => {
      const { cart, state } = setup();
      const r = await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const id = r.cart!.lines[0]!.id;
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) => cart.update([{ id, quantity: i + 2 }])),
      );
      expect(state.count("cart.updateLines")).toBeLessThanOrEqual(2);
      expect(state.count("cart.updateLines")).toBe(1);
      expect(results.every(x => x.cart!.lines[0]!.quantity === 11)).toBe(true);
      expect(cart.peek()!.lines[0]!.quantity).toBe(11);
    });

    it("coalesces updates queued behind an in-flight one into <= 2 calls", async () => {
      const { cart, state } = setup({ latency: 10 });
      const r = await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const id = r.cart!.lines[0]!.id;
      const first = cart.update([{ id, quantity: 2 }]);
      await sleep(1); // first update is now in flight
      const rest = Array.from({ length: 9 }, (_, i) => cart.update([{ id, quantity: i + 3 }]));
      await Promise.all([first, ...rest]);
      expect(state.calls.filter(c => c.op === "cart.updateLines").map(c => c.args[1])).toEqual([
        [{ id, quantity: 2 }],
        [{ id, quantity: 11 }],
      ]);
      expect(cart.peek()!.lines[0]!.quantity).toBe(11);
    });

    it("does not coalesce across other queued mutations", async () => {
      const { cart, state } = setup();
      const r = await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const id = r.cart!.lines[0]!.id;
      await Promise.all([
        cart.update([{ id, quantity: 2 }]),
        cart.add([{ merchandiseId: CAP, quantity: 1 }]),
        cart.update([{ id, quantity: 3 }]),
      ]);
      expect(state.count("cart.updateLines")).toBe(2);
      expect(state.calls.slice(-3).map(c => c.op)).toEqual([
        "cart.updateLines",
        "cart.addLines",
        "cart.updateLines",
      ]);
    });

    it("stale results do not overwrite peek()", async () => {
      const { cart, state } = setup({ latency: op => (op === "cart.get" ? 30 : 0) });
      await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const loading = cart.load({ fresh: true }); // engine snapshot: 1 line, delivered late
      await sleep(5);
      const added = cart.add([{ merchandiseId: CAP, quantity: 1 }]);
      const a = await added;
      expect(a.cart!.lines).toHaveLength(2);
      const loaded = await loading;
      expect(state.calls.slice(-2).map(c => c.op)).toEqual(["cart.get", "cart.addLines"]);
      expect(cart.peek()!.lines).toHaveLength(2);
      expect(loaded!.lines).toHaveLength(2);
    });

    it("load() waits for queued mutations", async () => {
      const { cart } = setup({ latency: 5 });
      void cart.add([{ merchandiseId: TEE, quantity: 1 }]);
      const loaded = await cart.load();
      expect(loaded!.lines).toHaveLength(1);
    });
  });
});

describe("makeCartSession: checkout, customer, gift cards", () => {
  it("checkout calls the adapter at call time, after queued mutations, never cached", async () => {
    const { cart, state } = setup();
    await expect(cart.checkout()).rejects.toMatchObject({ code: "cart-gone" });
    void cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    const h1 = await cart.checkout();
    const h2 = await cart.checkout();
    expect(h1.kind).toBe("redirect");
    expect(state.count("cart.checkout")).toBe(2);
    expect(h1).not.toEqual(h2);
  });

  it("checkout on a gone cart clears the ref", async () => {
    const { cart, state, ref } = setup({ capabilities: { cart: { checkout: "app" } } });
    await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    expect(await cart.checkout()).toEqual({ kind: "app", path: "/checkout" });
    state.expireCart();
    await expect(cart.checkout()).rejects.toMatchObject({ code: "cart-gone" });
    expect(ref()).toBeNull();
  });

  it("attachCustomer associates the cart with the logged-in customer (explicit)", async () => {
    const session = sessionStore();
    const { cart, adapter } = setup({}, US, session);
    await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    await adapter.customer!.login(
      { kind: "credentials", email: "demo@example.com", password: "password" },
      { market: US, session },
    );
    const r = await cart.attachCustomer();
    expect(r.cart!.buyer).toEqual({ email: "demo@example.com", loggedIn: true });
  });

  it("attachCustomer refetches for merge-on-login engines", async () => {
    const { cart, state } = setup({
      capabilities: {
        customer: {
          login: ["credentials"],
          register: true,
          cartAssociation: "merge-on-login",
          requiresServer: false,
        },
      },
    });
    await cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    const gets = state.count("cart.get");
    await cart.attachCustomer();
    expect(state.count("cart.get")).toBe(gets + 1);
    expect(state.count("cart.attachCustomer")).toBe(0);
  });

  it("adds and removes gift cards; unsupported engines throw", async () => {
    const { cart } = setup();
    await cart.add([{ merchandiseId: TEE, quantity: 2 }]);
    const r = await cart.addGiftCard("GIFT25");
    expect(r.cart!.giftCards).toHaveLength(1);
    expect(r.cart!.totals.total).toEqual({ amount: "25.00", currencyCode: "USD" });
    const removed = await cart.removeGiftCard(r.cart!.giftCards![0]!.id);
    expect(removed.cart!.giftCards).toEqual([]);

    const none = setup({ capabilities: { cart: { giftCards: false } } });
    await none.cart.add([{ merchandiseId: TEE, quantity: 1 }]);
    await expect(none.cart.addGiftCard("GIFT25")).rejects.toMatchObject({ code: "unsupported" });
  });

  it("works against a server-managed sentinel ref", async () => {
    const adapter = makeMemoryAdapter();
    const storage = serverManagedCartRef();
    expect(storage.get("any")).toEqual({ adapter: "remote", v: 1, data: "server" });
    storage.set("any", null);
    expect(storage.get("any")).toEqual({ adapter: "remote", v: 1, data: "server" });
    const cart = makeCartSession(adapter, { storage, market: () => US });
    // The memory engine does not know the sentinel, so it is rejected as foreign input.
    await expect(cart.load()).rejects.toMatchObject({ code: "invalid-input" });
  });
});

describe("cart ref storage", () => {
  afterEach(() => {
    for (const c of document.cookie.split(";")) {
      const name = c.split("=")[0]!.trim();
      if (name) document.cookie = `${name}=; Max-Age=0; Path=/`;
    }
    localStorage.clear();
  });

  it("marketScope is stable and normalized", () => {
    expect(marketScope({})).toBe("default");
    expect(marketScope({ currencyCode: "usd", country: "us", language: "EN" })).toBe(
      "c=US;l=en;cur=USD",
    );
    expect(marketScope({ country: "US", currencyCode: "USD", language: "en" })).toBe(
      marketScope({ language: "en", currencyCode: "USD", country: "US" }),
    );
    expect(marketScope({ channel: "eu" })).not.toBe(marketScope({ channel: "us" }));
  });

  it("parseCartRef rejects malformed values", () => {
    expect(parseCartRef(null)).toBeNull();
    expect(parseCartRef("nope")).toBeNull();
    expect(parseCartRef('{"adapter":"x","v":2,"data":"d"}')).toBeNull();
    expect(parseCartRef('{"adapter":"x","v":1,"data":"d","extra":1}')).toEqual({
      adapter: "x",
      v: 1,
      data: "d",
    });
  });

  it("cookieCartRefStorage round-trips per scope in document.cookie", () => {
    const s = cookieCartRefStorage();
    const ref = { adapter: "shopify", v: 1 as const, data: "gid://shopify/Cart/abc?key=s3cr;et=1" };
    s.set("c=US", ref);
    expect(document.cookie).toContain(`commerce_cart_${scopeHash("c=US")}=`);
    expect(s.get("c=US")).toEqual(ref);
    expect(s.get("c=CA")).toBeNull();
    s.set("c=US", null);
    expect(s.get("c=US")).toBeNull();
    expect(document.cookie).not.toContain(`commerce_cart_${scopeHash("c=US")}=`);
  });

  it("cookieCartRefStorage keeps refs in memory where cookies are blocked", () => {
    // A sandboxed iframe without allow-same-origin throws on any document.cookie access.
    const blocked = () => {
      throw new DOMException("The document is sandboxed", "SecurityError");
    };
    const spy = vi.spyOn(document, "cookie", "get").mockImplementation(blocked);
    const spySet = vi.spyOn(document, "cookie", "set").mockImplementation(blocked);
    try {
      const s = cookieCartRefStorage();
      const ref = { adapter: "a", v: 1 as const, data: "d" };
      expect(s.get("c=US")).toBeNull();
      s.set("c=US", ref);
      expect(s.get("c=US")).toEqual(ref);
      expect(s.get("c=CA")).toBeNull();
      s.set("c=US", null);
      expect(s.get("c=US")).toBeNull();
    } finally {
      spy.mockRestore();
      spySet.mockRestore();
    }
  });

  it("cookieCartRefStorage accepts a custom name", () => {
    const s = cookieCartRefStorage({ name: scope => `cart_${scope.replace(/\W/g, "")}` });
    s.set("c=US", { adapter: "a", v: 1, data: "d" });
    expect(document.cookie).toContain("cart_cUS=");
  });

  it("localCartRefStorage round-trips", () => {
    const s = localCartRefStorage();
    s.set("c=US", { adapter: "a", v: 1, data: "d" });
    expect(localStorage.getItem("commerce_cart:c=US")).toBeTruthy();
    expect(s.get("c=US")).toEqual({ adapter: "a", v: 1, data: "d" });
    s.set("c=US", null);
    expect(s.get("c=US")).toBeNull();
  });

  it("memoryCartRefStorage round-trips", () => {
    const s = memoryCartRefStorage();
    s.set("x", { adapter: "a", v: 1, data: "d" });
    expect(s.entries()).toEqual({ x: { adapter: "a", v: 1, data: "d" } });
    s.set("x", null);
    expect(s.get("x")).toBeNull();
  });

  it("works end to end with cookie storage", async () => {
    const adapter = makeMemoryAdapter();
    const cart = makeCartSession(adapter, { storage: cookieCartRefStorage(), market: () => US });
    await cart.add([{ merchandiseId: TEE_M, quantity: 1 }]);
    const again = makeCartSession(adapter, { storage: cookieCartRefStorage(), market: () => US });
    expect((await again.load())!.lines[0]!.merchandiseId).toBe(TEE_M);
  });
});
