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
 * Number of steps from `start` to `to`, without the rounding error of fractional numbers:
 * `(0.4 - 0.1) / 0.1` is `3.0000000000000004`, but it's 3 steps.
 * @param roundings number of operations that rounded `start`, `to` and the result
 */
export const stepsBetween = (start: number, to: number, step: number, roundings = 4): number => {
  const steps = (to - start) / step;
  const rounded = Math.round(steps);
  const error = (roundings * Number.EPSILON * Math.max(abs(start), abs(to))) / abs(step);
  return abs(steps - rounded) <= min(error, 1e-6) ? rounded : steps;
};

/** Number of items in `[start, to)`. */
export const rangeLength = (start: number, to: number, step: number): number =>
  start === to ? 0 : Math.max(1, ceil(stepsBetween(start, to, step)));

export const accessor = <T extends MaybeAccessor<unknown>>(a: Accessor<T>) =>
  (typeof a() === "function" ? a() : a.bind(void 0)) as Accessor<MaybeAccessorValue<T>>;

export const toFunction =
  <T, A extends [] | any[]>(a: Accessor<T | ((...args: A) => T)>) =>
  (...args: A): any => {
    const v = a();
    return typeof v === "function" ? (v as any)(...args) : v;
  };
