import { describe, expect, it } from "vitest";
import {
  isOptimisticId,
  makeOptimisticId,
  projectLines,
  type PendingLineOp,
} from "../src/cart/project.ts";
import { mergeWarnings, reconcileWarnings } from "../src/cart/reconcile.ts";
import type { Cart, CartLine } from "../src/types.ts";

const money = (amount: string) => ({ amount, currencyCode: "USD" });

const line = (
  id: string,
  merchandiseId: string,
  quantity: number,
  extra: Partial<CartLine> = {},
): CartLine => ({
  id,
  merchandiseId,
  title: merchandiseId,
  quantity,
  cost: {
    unit: money("10.00"),
    subtotal: money(`${quantity * 10}.00`),
    total: money(`${quantity * 10}.00`),
  },
  ...extra,
});

const cart = (lines: CartLine[], codes: Cart["discountCodes"] = []): Cart => ({
  publicId: "c1",
  lines,
  totalQuantity: lines.reduce((n, l) => n + l.quantity, 0),
  totals: { estimated: true },
  currencyCode: "USD",
  discountCodes: codes,
});

describe("projectLines", () => {
  const server = [line("l1", "v1", 1), line("l2", "v2", 2, { attributes: { engraving: "A" } })];

  it("returns untouched lines by identity", () => {
    const out = projectLines(server, [], { lineMerge: "merge" });
    expect(out).not.toBe(server);
    expect(out[0]).toBe(server[0]);
    expect(out[1]).toBe(server[1]);
  });

  it("merges an add into a matching line when lineMerge is merge, dropping cost", () => {
    const out = projectLines(
      server,
      [{ kind: "add", tempId: "optimistic:1", input: { merchandiseId: "v1", quantity: 2 } }],
      {
        lineMerge: "merge",
      },
    );
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ id: "l1", quantity: 3 });
    expect(out[0]!.cost).toBeUndefined();
    expect(out[1]).toBe(server[1]);
    expect(server[0]!.quantity).toBe(1); // server lines are not mutated
  });

  it("appends when attributes differ even with lineMerge merge", () => {
    const out = projectLines(
      server,
      [
        {
          kind: "add",
          tempId: "optimistic:9",
          input: { merchandiseId: "v2", quantity: 1, attributes: { engraving: "B" } },
        },
      ],
      { lineMerge: "merge" },
    );
    expect(out).toHaveLength(3);
    expect(out[2]).toMatchObject({
      id: "optimistic:9",
      merchandiseId: "v2",
      quantity: 1,
      attributes: { engraving: "B" },
    });
    expect(out[1]!.cost).toBeDefined();
  });

  it("treats {} and undefined attributes as equal", () => {
    const out = projectLines(
      server,
      [
        {
          kind: "add",
          tempId: "optimistic:2",
          input: { merchandiseId: "v1", quantity: 1, attributes: {} },
        },
      ],
      { lineMerge: "merge" },
    );
    expect(out).toHaveLength(2);
    expect(out[0]!.quantity).toBe(2);
  });

  it("appends for separate/unknown line merge, with preview fields but never cost", () => {
    for (const lineMerge of ["separate", "unknown"] as const) {
      const out = projectLines(
        server,
        [
          {
            kind: "add",
            tempId: "optimistic:3",
            input: { merchandiseId: "v1", quantity: 1 },
            preview: {
              title: "Tee",
              id: "ignored",
              cost: { total: money("1.00") },
              image: { url: "x" },
            },
          },
        ],
        { lineMerge },
      );
      expect(out).toHaveLength(3);
      expect(out[2]).toEqual({
        id: "optimistic:3",
        merchandiseId: "v1",
        quantity: 1,
        title: "Tee",
        image: { url: "x" },
      });
    }
  });

  it("updates quantities (dropping cost) and removes on quantity <= 0", () => {
    const ops: PendingLineOp[] = [
      { kind: "update", id: "l1", quantity: 5 },
      { kind: "update", id: "l2", quantity: 0 },
      { kind: "update", id: "missing", quantity: 3 },
    ];
    const out = projectLines(server, ops, { lineMerge: "merge" });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "l1", quantity: 5 });
    expect(out[0]!.cost).toBeUndefined();
  });

  it("removes lines and applies ops in order (add then update the optimistic line)", () => {
    const out = projectLines(
      server,
      [
        { kind: "remove", id: "l1" },
        { kind: "add", tempId: "optimistic:4", input: { merchandiseId: "v3", quantity: 1 } },
        { kind: "update", id: "optimistic:4", quantity: 4 },
      ],
      { lineMerge: "separate" },
    );
    expect(out.map(l => [l.id, l.quantity])).toEqual([
      ["l2", 2],
      ["optimistic:4", 4],
    ]);
  });

  it("makes unique optimistic ids", () => {
    const a = makeOptimisticId();
    const b = makeOptimisticId();
    expect(a).not.toBe(b);
    expect(isOptimisticId(a)).toBe(true);
    expect(isOptimisticId("gid://Line/1")).toBe(false);
  });
});

describe("reconcileWarnings", () => {
  it("detects a silent clamp on update", () => {
    const after = cart([line("l1", "v1", 2)]);
    const w = reconcileWarnings(
      { kind: "update", lines: [{ id: "l1", quantity: 5 }] },
      null,
      after,
    );
    expect(w).toEqual([
      expect.objectContaining({ code: "quantity-adjusted", lineId: "l1", requested: 5, actual: 2 }),
    ]);
  });

  it("is quiet when the update landed", () => {
    const after = cart([line("l1", "v1", 5)]);
    expect(
      reconcileWarnings({ kind: "update", lines: [{ id: "l1", quantity: 5 }] }, null, after),
    ).toEqual([]);
    expect(
      reconcileWarnings({ kind: "update", lines: [{ id: "l2", quantity: 0 }] }, null, after),
    ).toEqual([]);
  });

  it("detects a clamp on add relative to the merged line's previous quantity", () => {
    const before = cart([line("l1", "v1", 2)]);
    const ok = cart([line("l1", "v1", 5)]);
    expect(
      reconcileWarnings({ kind: "add", lines: [{ merchandiseId: "v1", quantity: 3 }] }, before, ok),
    ).toEqual([]);
    const clamped = cart([line("l1", "v1", 3)]);
    expect(
      reconcileWarnings(
        { kind: "add", lines: [{ merchandiseId: "v1", quantity: 3 }] },
        before,
        clamped,
      ),
    ).toEqual([
      expect.objectContaining({ code: "quantity-adjusted", lineId: "l1", requested: 3, actual: 1 }),
    ]);
  });

  it("aggregates several inputs for the same line and reports dropped merchandise", () => {
    const after = cart([line("l1", "v1", 2)]);
    const w = reconcileWarnings(
      {
        kind: "add",
        lines: [
          { merchandiseId: "v1", quantity: 1 },
          { merchandiseId: "v1", quantity: 1 },
          { merchandiseId: "v9", quantity: 1 },
        ],
      },
      null,
      after,
    );
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ code: "quantity-adjusted", requested: 1, actual: 0 });
    expect(w[0]!.lineId).toBeUndefined();
  });

  it("detects missing and not-applicable discount codes (case-insensitive)", () => {
    const after = cart(
      [],
      [
        { code: "save10", applicable: true },
        { code: "OLD", applicable: false, reason: "Expired" },
      ],
    );
    expect(reconcileWarnings({ kind: "discount", codes: ["SAVE10"] }, null, after)).toEqual([]);
    expect(reconcileWarnings({ kind: "discount", codes: ["OLD", "NOPE"] }, null, after)).toEqual([
      { code: "discount-not-applicable", message: "Expired", discountCode: "OLD" },
      expect.objectContaining({ code: "discount-not-applicable", discountCode: "NOPE" }),
    ]);
  });

  it("dedupes against warnings the adapter already reported", () => {
    const after = cart([line("l1", "v1", 2)], [{ code: "X", applicable: false }]);
    const reported = [
      { code: "quantity-adjusted", message: "engine", lineId: "l1" },
      { code: "discount-not-applicable", message: "engine", discountCode: "x" },
    ];
    expect(
      reconcileWarnings(
        { kind: "update", lines: [{ id: "l1", quantity: 9 }] },
        null,
        after,
        reported,
      ),
    ).toEqual([]);
    expect(reconcileWarnings({ kind: "discount", codes: ["X"] }, null, after, reported)).toEqual(
      [],
    );
    // A line-less adapter warning of the same code covers line-specific detections.
    expect(
      reconcileWarnings({ kind: "update", lines: [{ id: "l1", quantity: 9 }] }, null, after, [
        { code: "quantity-adjusted", message: "engine" },
      ]),
    ).toEqual([]);
  });

  it("returns nothing for a gone cart or other requests", () => {
    expect(
      reconcileWarnings({ kind: "update", lines: [{ id: "l1", quantity: 1 }] }, null, null),
    ).toEqual([]);
    expect(reconcileWarnings({ kind: "other" }, null, cart([]))).toEqual([]);
    expect(reconcileWarnings({ kind: "remove", ids: ["l1"] }, null, cart([]))).toEqual([]);
  });

  it("mergeWarnings keeps distinct key-less warnings and drops exact duplicates", () => {
    const a = { code: "line-not-replayed", message: "a" };
    const b = { code: "line-not-replayed", message: "b" };
    expect(mergeWarnings([], [a, b, a])).toEqual([a, b]);
  });
});
