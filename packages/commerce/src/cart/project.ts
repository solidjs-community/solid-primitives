import type { Capabilities } from "../adapter.ts";
import type { CartLine, CustomizationValue, ID, LineInput } from "../types.ts";

/** A not-yet-confirmed line mutation, used for optimistic projection. */
export type PendingLineOp =
  | {
      kind: "add";
      /** Id of the projected line when it is appended. Use {@link makeOptimisticId}. */
      tempId: ID;
      input: LineInput;
      /** Display fields (title, image, selection…) for the projected line. `cost` is ignored. */
      preview?: Partial<CartLine>;
    }
  | { kind: "update"; id: ID; quantity: number }
  | { kind: "remove"; id: ID };

let optimisticCounter = 0;

/** Returns a fresh `optimistic:<n>` line id. */
export function makeOptimisticId(): ID {
  return `optimistic:${++optimisticCounter}`;
}

/** `true` for ids produced by {@link makeOptimisticId}. */
export const isOptimisticId = (id: ID): boolean => id.startsWith("optimistic:");

const isEmpty = (o: object | undefined): boolean => !o || Object.keys(o).length === 0;

/** Structural equality for JSON-like values; `undefined` and `{}` are equal. */
export function sameRecord(
  a: Record<string, string | CustomizationValue> | undefined,
  b: Record<string, string | CustomizationValue> | undefined,
): boolean {
  if (isEmpty(a) && isEmpty(b)) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every(k => k in b && deepEqual(a[k], b[k]));
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every(k => Object.hasOwn(b, k) && deepEqual((a as any)[k], (b as any)[k]));
}

/** Whether an add of `input` targets the same line as `line` (same merchandise, attributes, customizations). */
export function sameLineKey(
  line: Pick<CartLine, "merchandiseId" | "attributes" | "customizations" | "parentLineId">,
  input: Pick<LineInput, "merchandiseId" | "attributes" | "customizations" | "parentLineId">,
): boolean {
  return (
    line.merchandiseId === input.merchandiseId &&
    (line.parentLineId ?? undefined) === (input.parentLineId ?? undefined) &&
    sameRecord(line.attributes, input.attributes) &&
    sameRecord(line.customizations, input.customizations)
  );
}

function withoutCost(line: CartLine, quantity: number): CartLine {
  const { cost: _cost, ...rest } = line;
  return { ...rest, quantity };
}

/**
 * @internal Applies a single optimistic line op in place onto `lines` (a draft or shallow copy).
 * Returns the affected line id for `add` ops (`undefined` when `quantity <= 0`).
 */
export function applyPendingLineOp(
  lines: CartLine[],
  op: PendingLineOp,
  caps: Pick<Capabilities["cart"], "lineMerge">,
): ID | undefined {
  if (op.kind === "add") {
    const { input } = op;
    const idx = caps.lineMerge === "merge" ? lines.findIndex(l => sameLineKey(l, input)) : -1;
    if (idx >= 0) {
      const line = lines[idx]!;
      lines[idx] = withoutCost(line, line.quantity + input.quantity);
      return line.id;
    }
    if (input.quantity > 0) {
      const { cost: _c, id: _i, quantity: _q, merchandiseId: _m, ...preview } = op.preview ?? {};
      const line: CartLine = {
        title: "",
        ...preview,
        id: op.tempId,
        merchandiseId: input.merchandiseId,
        quantity: input.quantity,
      };
      if (input.attributes) line.attributes = { ...input.attributes };
      if (input.customizations) line.customizations = { ...input.customizations };
      if (input.parentLineId) line.parentLineId = input.parentLineId;
      lines.push(line);
      return op.tempId;
    }
    return undefined;
  }
  const idx = lines.findIndex(l => l.id === op.id);
  if (idx < 0) return undefined;
  if (op.kind === "remove" || op.quantity <= 0) lines.splice(idx, 1);
  else lines[idx] = withoutCost(lines[idx]!, op.quantity);
  return op.id;
}

/**
 * Pure optimistic projection of line presence and quantities.
 *
 * - `add` merges into an existing line only when `lineMerge === "merge"` and attributes and
 *   customizations match; otherwise it appends a line with id `tempId`.
 * - `update` to a quantity `<= 0` removes the line.
 * - Any line touched by an op loses its server-computed `cost` (totals are never computed client-side).
 *
 * Untouched lines keep their object identity.
 */
export function projectLines(
  server: readonly CartLine[],
  ops: readonly PendingLineOp[],
  caps: Pick<Capabilities["cart"], "lineMerge">,
): CartLine[] {
  const lines = server.slice();
  for (const op of ops) applyPendingLineOp(lines, op, caps);
  return lines;
}
