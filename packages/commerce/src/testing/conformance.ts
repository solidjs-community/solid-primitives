import {
  checkCapabilities,
  type CommerceAdapter,
  type OpContext,
  type SessionStore,
} from "../adapter.ts";
import { isCommerceError } from "../errors.ts";
import type { Cart, CartRef, CartResult, ID, Market } from "../types.ts";
import { makeCartSession } from "../cart/session.ts";
import { marketScope, memoryCartRefStorage } from "../cart/storage.ts";

/** Which engine data the suite may use. All ids must exist in the engine (or its recorded fixtures). */
export interface ConformanceFixtures {
  /** Market every op runs in. Default `{}`. */
  market?: Market;
  /** Purchasable merchandise (variant) ids with stock for at least 3 units. The first is required. */
  merchandiseIds: [ID, ...ID[]];
  /** A product that exists, addressed by every `capabilities.product.lookupBy` key it declares. */
  product: { slug?: string; id?: ID };
  /** A product that does not exist. Default slug/id `__conformance_missing__`. */
  unknownProduct?: { slug?: string; id?: ID };
  /** Codes for discount assertions. Skipped when absent or `discounts.max === 0`. */
  discountCodes?: { valid?: string; invalid?: string };
  /** Collection handle for catalog queries. */
  collection?: string;
  /** Search term for search-context sorts. Default `"a"`. */
  searchTerm?: string;
  /** Page size for pagination checks. Default 2. */
  pageSize?: number;
  /** Session store per test (server-session engines). Default an in-memory map. */
  session?: () => SessionStore;
}

/** The subset of a test runner the suite needs (vitest, jest, bun:test, …). */
export interface ConformanceRunner {
  describe: (name: string, fn: () => void) => void;
  it: (name: string, fn: () => Promise<void> | void) => void;
  expect: (actual: unknown) => any;
}

const memorySession = (): SessionStore => {
  const m = new Map<string, string>();
  return { get: k => m.get(k), set: (k, v) => void (v === undefined ? m.delete(k) : m.set(k, v)) };
};

/** Every `{ amount, currencyCode }` object inside `value`, with its path. */
function collectMoney(value: unknown, path = "$", out: { path: string; money: any }[] = []) {
  if (!value || typeof value !== "object") return out;
  if ("amount" in value && "currencyCode" in value) out.push({ path, money: value });
  for (const [k, v] of Object.entries(value)) if (k !== "raw") collectMoney(v, `${path}.${k}`, out);
  return out;
}

/** Problems with money fields: floats, non-decimal strings, lower-case currencies. */
export function moneyProblems(value: unknown): string[] {
  return collectMoney(value).flatMap(({ path, money }) => {
    const p: string[] = [];
    if (typeof money.amount !== "string" || !/^-?\d+(\.\d+)?$/.test(money.amount))
      p.push(`${path}.amount is not a decimal string: ${JSON.stringify(money.amount)}`);
    if (
      typeof money.currencyCode !== "string" ||
      money.currencyCode !== money.currencyCode.toUpperCase() ||
      !money.currencyCode
    )
      p.push(`${path}.currencyCode is not upper-case: ${JSON.stringify(money.currencyCode)}`);
    return p;
  });
}

/**
 * Run the adapter conformance suite (DESIGN §8.6) with any test runner.
 *
 * ```ts
 * import { describe, it, expect } from "vitest";
 * runAdapterConformance("memory", () => makeMemoryAdapter(), { merchandiseIds: ["var_cap_red"], product: { slug: "cap" } }, { describe, it, expect });
 * ```
 */
export function runAdapterConformance(
  name: string,
  makeAdapter: () => CommerceAdapter | Promise<CommerceAdapter>,
  fixtures: ConformanceFixtures,
  t: ConformanceRunner,
): void {
  const { describe, it, expect } = t;
  const market = fixtures.market ?? {};
  const [merch1, merch2] = fixtures.merchandiseIds;
  const pageSize = fixtures.pageSize ?? 2;

  const setup = async () => {
    const adapter = await makeAdapter();
    const ctx: OpContext = { market, session: (fixtures.session ?? memorySession)() };
    return { adapter, ctx };
  };

  /** Create a cart holding one unit of `merch1` via the declared creation path. */
  const createWithLine = async (adapter: CommerceAdapter, ctx: OpContext): Promise<CartResult> => {
    const lines = [{ merchandiseId: merch1, quantity: 1 }];
    const caps = adapter.capabilities.cart;
    return adapter.cart.create && (caps.createEmpty || caps.identity === "ref")
      ? adapter.cart.create(lines, ctx)
      : adapter.cart.addLines(null, lines, ctx);
  };

  const noSecret = (cart: Cart | null, ref: CartRef | null) => {
    if (!cart || !ref) return;
    expect(cart.publicId.includes(ref.data)).toBe(false);
    expect(JSON.stringify(cart).includes(ref.data)).toBe(false);
  };

  describe(`adapter conformance: ${name}`, () => {
    it("declares capabilities that match its operations", async () => {
      const { adapter } = await setup();
      expect(checkCapabilities(adapter)).toEqual([]);
    });

    it("creates a cart, round-trips the ref through JSON, and keeps the ref secret", async () => {
      const { adapter, ctx } = await setup();
      const created = await createWithLine(adapter, ctx);
      expect(created.cart).toBeTruthy();
      expect(created.ref).toBeTruthy();
      noSecret(created.cart, created.ref);
      const ref = JSON.parse(JSON.stringify(created.ref)) as CartRef;
      expect(ref).toEqual(created.ref);
      const got = await adapter.cart.get(ref, ctx);
      expect(got.cart?.publicId).toBe(created.cart!.publicId);
      noSecret(got.cart, got.ref ?? ref);
      expect(moneyProblems(got.cart)).toEqual([]);
    });

    it("adds and updates a line, and get() returns it", async () => {
      const { adapter, ctx } = await setup();
      let res = await createWithLine(adapter, ctx);
      if (merch2)
        res = await adapter.cart.addLines(res.ref!, [{ merchandiseId: merch2, quantity: 1 }], ctx);
      let got = await adapter.cart.get(res.ref, ctx);
      const line = got.cart!.lines.find(l => l.merchandiseId === merch1);
      expect(line?.quantity).toBe(1);
      if (merch2) expect(got.cart!.lines.some(l => l.merchandiseId === merch2)).toBe(true);
      res = await adapter.cart.updateLines(
        got.ref ?? res.ref!,
        [{ id: line!.id, quantity: 3 }],
        ctx,
      );
      got = await adapter.cart.get(res.ref, ctx);
      expect(got.cart!.lines.find(l => l.merchandiseId === merch1)?.quantity).toBe(3);
      expect(moneyProblems(got.cart)).toEqual([]);
      noSecret(got.cart, got.ref);
    });

    it("quantity 0 behaves as declared by zeroQuantity", async () => {
      const { adapter, ctx } = await setup();
      const res = await createWithLine(adapter, ctx);
      const line = res.cart!.lines.find(l => l.merchandiseId === merch1)!;
      if (adapter.capabilities.cart.zeroQuantity === "removes") {
        const after = await adapter.cart.updateLines(res.ref!, [{ id: line.id, quantity: 0 }], ctx);
        expect(after.cart?.lines.some(l => l.id === line.id) ?? false).toBe(false);
      } else {
        let threw = false;
        try {
          await adapter.cart.updateLines(res.ref!, [{ id: line.id, quantity: 0 }], ctx);
        } catch {
          threw = true;
        }
        expect(threw).toBe(true);
      }
      // Through the session, quantity 0 always removes.
      const storage = memoryCartRefStorage();
      const session = makeCartSession(adapter, {
        storage,
        market: () => market,
        session: ctx.session,
      });
      const added = await session.add([{ merchandiseId: merch1, quantity: 1 }]);
      const id = added.cart!.lines.find(l => l.merchandiseId === merch1)!.id;
      const removed = await session.update([{ id, quantity: 0 }]);
      expect(removed.cart?.lines.some(l => l.id === id) ?? false).toBe(false);
      if (adapter.capabilities.cart.identity === "ref")
        expect(Boolean(storage.get(marketScope(market)))).toBe(Boolean(removed.cart));
      session.dispose();
    });

    if (fixtures.discountCodes?.valid || fixtures.discountCodes?.invalid)
      it("reports discount applicability as data or warnings, never as a throw", async () => {
        const { adapter, ctx } = await setup();
        if (adapter.capabilities.cart.discounts.max <= 0) return;
        const session = makeCartSession(adapter, {
          storage: memoryCartRefStorage(),
          market: () => market,
          session: ctx.session,
        });
        await session.add([{ merchandiseId: merch1, quantity: 1 }]);
        const { valid, invalid } = fixtures.discountCodes!;
        if (invalid) {
          const r = await session.applyDiscount(invalid);
          const flagged =
            r.warnings.some(w => w.code === "discount-not-applicable") ||
            !!r.cart?.discountCodes.some(
              d => d.code.toLowerCase() === invalid.toLowerCase() && !d.applicable,
            );
          expect(flagged).toBe(true);
        }
        if (valid) {
          const r = await session.applyDiscount(valid);
          expect(
            r.cart?.discountCodes.some(
              d => d.code.toLowerCase() === valid.toLowerCase() && d.applicable,
            ),
          ).toBe(true);
          expect(
            r.warnings.some(w => w.code === "discount-not-applicable" && w.discountCode === valid),
          ).toBe(false);
          expect(moneyProblems(r.cart)).toEqual([]);
        }
        session.dispose();
      });

    it("queries the catalog with items and pageInfo; the next cursor yields different items", async () => {
      const { adapter, ctx } = await setup();
      const base = fixtures.collection ? { collection: fixtures.collection } : {};
      const page = await adapter.catalog.query({ ...base, first: pageSize }, ctx);
      expect(Array.isArray(page.items)).toBe(true);
      expect(page.items.length).toBeGreaterThan(0);
      expect(typeof page.pageInfo).toBe("object");
      expect(Array.isArray(page.facets)).toBe(true);
      expect(moneyProblems(page)).toEqual([]);
      if (page.pageInfo.next) {
        const next = await adapter.catalog.query(
          { ...base, first: pageSize, cursor: page.pageInfo.next },
          ctx,
        );
        const firstIds = new Set(page.items.map(i => i.id));
        expect(next.items.length).toBeGreaterThan(0);
        expect(next.items.some(i => firstIds.has(i.id))).toBe(false);
      }
    });

    it("accepts every declared sort", async () => {
      const { adapter, ctx } = await setup();
      for (const sort of adapter.capabilities.catalog.sorts) {
        const inCollection = sort.contexts.includes("all") || sort.contexts.includes("collection");
        const q =
          inCollection && fixtures.collection
            ? { collection: fixtures.collection, sort: sort.id, first: pageSize }
            : inCollection
              ? { sort: sort.id, first: pageSize }
              : { term: fixtures.searchTerm ?? "a", sort: sort.id, first: pageSize };
        const page = await adapter.catalog.query(q, ctx);
        expect(Array.isArray(page.items)).toBe(true);
      }
    });

    it("gets a product by every declared lookup key, and unknown products are null", async () => {
      const { adapter, ctx } = await setup();
      const unknown = fixtures.unknownProduct ?? {
        slug: "__conformance_missing__",
        id: "__conformance_missing__",
      };
      let expectedId: ID | undefined;
      for (const by of adapter.capabilities.product.lookupBy) {
        const key = fixtures.product[by];
        if (!key) continue;
        const p = await adapter.product.get(by === "slug" ? { slug: key } : { id: key }, ctx);
        expect(p).toBeTruthy();
        expectedId ??= p!.id;
        expect(p!.id).toBe(expectedId);
        expect(Array.isArray(p!.variants)).toBe(true);
        expect(moneyProblems(p)).toEqual([]);
        const missingKey = unknown[by];
        if (missingKey)
          expect(
            await adapter.product.get(
              by === "slug" ? { slug: missingKey } : { id: missingKey },
              ctx,
            ),
          ).toBeNull();
      }
      expect(expectedId).toBeTruthy();
    });

    it("returns a checkout handoff of the declared kind", async () => {
      const { adapter, ctx } = await setup();
      const res = await createWithLine(adapter, ctx);
      const handoff = await adapter.cart.checkout(res.ref!, ctx);
      expect(handoff.kind).toBe(adapter.capabilities.cart.checkout);
      if (handoff.kind === "redirect" || handoff.kind === "embedded")
        expect(typeof handoff.url).toBe("string");
    });

    it("a gone cart reads as null, not a throw", async () => {
      const { adapter, ctx } = await setup();
      const res = await createWithLine(adapter, ctx);
      const bogus: CartRef = { ...res.ref!, data: `${res.ref!.data}__gone` };
      let out: CartResult | undefined;
      try {
        out = await adapter.cart.get(bogus, ctx);
      } catch (e) {
        // A malformed ref may be rejected as invalid input, never as a transport error.
        expect(isCommerceError(e) && e.code !== "transport").toBe(true);
        return;
      }
      expect(out.cart).toBeNull();
    });
  });
}
