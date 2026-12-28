import type { MaybeAccessor, MaybeAccessorValue } from "@solid-primitives/utils";
import type { Accessor } from "solid-js";

export type RangeProps =
  | { start?: number; to: number; step?: number }
  | [start: MaybeAccessor<number>, to: MaybeAccessor<number>, step?: MaybeAccessor<number>];

export const abs: typeof Math.abs = Math.abs;
export const sign: typeof Math.sign = Math.sign;
export const min: typeof Math.min = Math.min;
export const ceil: typeof Math.ceil = Math.ceil;

/**
 * Number of items in `[start, to)`. A rounding error in a fractional range doesn't add an item:
 * `(0.4 - 0.1) / 0.1` is `3.0000000000000004`, but the range has 3 items.
 */
export const rangeLength = (start: number, to: number, step: number): number => {
  const length = (to - start) / step;
  const rounded = Math.round(length);
  const error = (4 * Number.EPSILON * Math.max(abs(start), abs(to))) / abs(step);
  return abs(length - rounded) <= error ? rounded : ceil(length);
};

export const accessor = <T extends MaybeAccessor<unknown>>(a: Accessor<T>) =>
  (typeof a() === "function" ? a() : a.bind(void 0)) as Accessor<MaybeAccessorValue<T>>;

export const toFunction =
  <T, A extends [] | any[]>(a: Accessor<T | ((...args: A) => T)>) =>
  (...args: A): any => {
    const v = a();
    return typeof v === "function" ? (v as any)(...args) : v;
  };
