import { sameCode } from "../internal/shared.ts";
import type { Cart, CartWarning, ID, LineInput, LineUpdate } from "../types.ts";
import { sameLineKey } from "./project.ts";

/** What a mutation asked for, used to detect what the engine silently changed. */
export type ReconcileRequest =
  | { kind: "add"; lines: LineInput[] }
  | { kind: "update"; lines: Pick<LineUpdate, "id" | "quantity">[] }
  | { kind: "remove"; ids: ID[] }
  | { kind: "discount"; codes: string[] }
  | { kind: "other" };

/** Key used to decide whether a detected warning is already covered by an adapter-reported one. */
function covers(reported: CartWarning, detected: CartWarning): boolean {
  if (reported.code !== detected.code) return false;
  if (detected.lineId !== undefined)
    return reported.lineId === undefined
      ? reported.discountCode === undefined
      : reported.lineId === detected.lineId;
  if (detected.discountCode !== undefined)
    return (
      reported.discountCode === undefined || sameCode(reported.discountCode, detected.discountCode)
    );
  return true;
}

/** Concatenate warnings, dropping detected ones already covered by `reported` and exact duplicates. */
export function mergeWarnings(
  reported: readonly CartWarning[],
  detected: readonly CartWarning[],
): CartWarning[] {
  const out = reported.slice();
  for (const w of detected)
    if (
      !reported.some(r => covers(r, w)) &&
      !out.some(o => o.code === w.code && o.message === w.message)
    )
      out.push(w);
  return out;
}

/**
 * Detects changes the engine made without reporting them: silent quantity clamps, and
 * discount codes that were requested but are missing or `applicable: false`.
 *
 * Returns only warnings not already covered by `reported` (the adapter's own warnings).
 * Quantities are compared as integers; no money is computed.
 */
export function reconcileWarnings(
  requested: ReconcileRequest,
  before: Cart | null,
  after: Cart | null,
  reported: readonly CartWarning[] = [],
): CartWarning[] {
  if (!after) return [];
  const detected: CartWarning[] = [];

  if (requested.kind === "update") {
    for (const u of requested.lines) {
      const line = after.lines.find(l => l.id === u.id);
      const actual = line?.quantity ?? 0;
      if (actual !== Math.max(0, u.quantity))
        detected.push({
          code: "quantity-adjusted",
          message: `Requested quantity ${u.quantity} but the cart has ${actual}.`,
          lineId: u.id,
          requested: u.quantity,
          actual,
        });
    }
  } else if (requested.kind === "add") {
    // Aggregate by line key: several inputs may target the same line.
    const groups: { input: LineInput; requested: number }[] = [];
    for (const input of requested.lines) {
      const g = groups.find(g => sameLineKey(g.input, input));
      if (g) g.requested += input.quantity;
      else groups.push({ input, requested: input.quantity });
    }
    for (const g of groups) {
      const sum = (c: Cart | null) =>
        (c?.lines ?? []).filter(l => sameLineKey(l, g.input)).reduce((n, l) => n + l.quantity, 0);
      const added = sum(after) - sum(before);
      if (added < g.requested) {
        const line = after.lines.find(l => sameLineKey(l, g.input));
        const w: CartWarning = {
          code: "quantity-adjusted",
          message: line
            ? `Requested ${g.requested} of ${g.input.merchandiseId} but ${Math.max(0, added)} were added.`
            : `${g.input.merchandiseId} was not added to the cart.`,
          requested: g.requested,
          actual: Math.max(0, added),
        };
        if (line) w.lineId = line.id;
        detected.push(w);
      }
    }
  } else if (requested.kind === "discount") {
    for (const code of requested.codes) {
      const found = after.discountCodes.find(d => sameCode(d.code, code));
      if (!found)
        detected.push({
          code: "discount-not-applicable",
          message: `Discount code "${code}" was not applied.`,
          discountCode: code,
        });
      else if (!found.applicable)
        detected.push({
          code: "discount-not-applicable",
          message: found.reason ?? `Discount code "${code}" is not applicable to this cart.`,
          discountCode: code,
        });
    }
  }

  const out: CartWarning[] = [];
  for (const w of detected) {
    if (
      !reported.some(r => covers(r, w)) &&
      !out.some(o => o.code === w.code && o.message === w.message)
    )
      out.push(w);
  }
  return out;
}
