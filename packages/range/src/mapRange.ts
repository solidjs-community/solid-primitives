import {
  type Accessor,
  createRoot,
  getOwner,
  onCleanup,
  runWithOwner,
  untrack,
  DEV,
  createMemo,
} from "solid-js";
import { isServer, type JSX } from "@solidjs/web";
import {
  abs,
  accessor,
  rangeLength,
  type RangeProps,
  sign,
  stepsBetween,
  toFunction,
} from "./common.ts";

/**
 * Reactively maps a number range of specified `stop`, `to` and `step`, with a callback function - underlying helper for the `<Range>` control flow.
 * @param getStart number accessor of the start of the range
 * @param getTo number accessor of the end of the range *(not included in the range)*
 * @param getStep number accessor of the difference between two points in the range *(negative step value depends on the `to` being greater/smaller than `start`, not this argument)*
 * @param mapFn reactive function used to create mapped output item array
 * @param options a fallback for when the input list is empty or missing
 * @returns mapped input array signal
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/range#mapRange
 * @example
 * ```tsx
 * const [to, setTo] = createSignal(5)
 * const mapped = mapRange(() => 0, to, () => 0.5, number => {
 *    const [value, setValue] = createSignal(number);
 *    createEffect(
 *      () => value(),
 *      value => {...},
 *    )
 *    return value
 * })
 * mapped() // => [0, 0.5, 1, 1.5, 2...]
 * setTo(3) // changes the output array, mapping only added numbers
 * ```
 */
export function mapRange<T>(
  getStart: Accessor<number>,
  getTo: Accessor<number>,
  getStep: Accessor<number>,
  mapFn: (n: number) => T,
  options: { fallback?: Accessor<T> } = {},
): Accessor<T[]> {
  const owner = createRoot(() => getOwner());
  let disposers: VoidFunction[] = [],
    items: T[] = [],
    prevStart = 0,
    prevStep = 1,
    fallback = false;

  onCleanup(() => disposers.forEach(f => f()));

  const mapper = (i: number, n: number, itemsList: T[], disposersList: VoidFunction[]): void =>
    runWithOwner(owner, () =>
      createRoot(dispose => {
        try {
          itemsList[i] = mapFn(n);
          disposersList[i] = dispose;
        } catch (err) {
          dispose();
          throw err;
        }
      }),
    );

  const mapNewRange = (start: number, to: number, step: number): T[] => {
    const newLength = rangeLength(start, to, step);

    // new range is empty
    if (newLength === 0) {
      disposers.forEach(f => f());

      if (options.fallback) {
        fallback = true;
        return runWithOwner(owner, () =>
          createRoot(dispose => {
            try {
              const mapped = options.fallback!();
              disposers = [dispose];
              return (items = [mapped]);
            } catch (err) {
              dispose();
              throw err;
            }
          }),
        );
      }

      disposers = [];
      return (items = []);
    }

    if (fallback) {
      fallback = false;
      disposers[0]!();
      items = [];
      disposers = [];
    }

    const newItems: T[] = [];
    const newDisposers: VoidFunction[] = [];
    // `n` is rounded in each step, in this range and in the previous one
    const roundings = 4 + newLength + items.length;
    const added: number[] = [];
    const kept = new Set<number>();

    try {
      for (let i = 0, n = start; i < newLength; i++, n += step) {
        const index = stepsBetween(prevStart, n, prevStep, roundings);
        // keep the item if the number was in the previous range
        if (index in disposers && !kept.has(index)) {
          newItems[i] = items[index]!;
          newDisposers[i] = disposers[index]!;
          kept.add(index);
        } else {
          mapper(i, n, newItems, newDisposers);
          added.push(i);
        }
      }
    } catch (err) {
      added.forEach(i => newDisposers[i]!());
      throw err;
    }

    disposers.forEach((f, i) => kept.has(i) || f());
    disposers = newDisposers;
    return (items = newItems);
  };

  return () => {
    const evalOwner = getOwner();
    if (owner && evalOwner && "_fn" in evalOwner) {
      (owner as { _parentComputed?: unknown })._parentComputed = evalOwner;
    }
    let _step = getStep();
    if (_step === 0) {
      // oxlint-disable-next-line no-console
      if (!isServer && DEV) console.warn("Range cannot have a step of 0");
      return items;
    }
    const _start = getStart();
    const _to = getTo();
    _step = abs(_step) * sign(_to - _start || 1);
    const list = untrack(mapNewRange.bind(void 0, _start, _to, _step));
    prevStart = _start;
    prevStep = _step;
    return list;
  };
}

/**
 * Creates a list of elements by mapping a number range of specified `start`, `to`, and `step`.
 * @param start beginning of the number range *(defaults to 0)*
 * @param to end *(not included)* of the number range
 * @param step difference between two points in the range *(negative step value depends on the `to` being greater/smaller then `start`, not this argument)* *(defaults to 1)*
 * @param fallback element returned when the range size is 0
 * @param children render function, recives plain number value
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/range#Range
 * @example
 * ```tsx
 * <Range start={2} to={14} step={0.5}>
 *    {n => <div>{n}</div>}
 * </Range>
 * ```
 */
export function Range<T>(
  props: RangeProps & {
    fallback?: T;
    children: ((number: number) => T) | T;
  },
): JSX.Element {
  let start: Accessor<number>, to: Accessor<number>, step: Accessor<number>;
  if ("to" in props) {
    start = () => props.start ?? 0;
    to = () => props.to;
    step = () => props.step ?? 1;
  } else {
    start = accessor(() => props[0]);
    to = accessor(() => props[1]);
    step = accessor(() => props[2] ?? 1);
  }
  return createMemo(
    mapRange(
      start,
      to,
      step,
      toFunction(() => props.children),
      "fallback" in props ? { fallback: () => props.fallback } : undefined,
    ),
  ) as unknown as JSX.Element;
}
