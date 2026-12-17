import {
  access,
  type MaybeAccessor,
  accessWith,
  noop,
  onClientSettled,
} from "@solid-primitives/utils";
import { isServer } from "@solidjs/web";
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  createStore,
  isHydrating,
  onCleanup,
  type Store,
  untrack,
} from "solid-js";
import { DEFAULT_MESSAGES, HOUR, MINUTE } from "./variables.ts";
import {
  formatDate,
  formatDateRelative,
  getCountdown,
  getDate,
  getDateDifference,
} from "./utils.ts";
import type {
  Countdown,
  DateInit,
  DateSetter,
  GetUpdateInterval,
  TimeAgoOptions,
  TimeoutSource,
} from "./types.ts";

/**
 * Creates a reactive `Date` signal.
 *
 * @param init timestamp `number` | date `string` | `Date` instance; *May be a reactive signal*
 * @returns [`Date` signal, setter function]
 */
export const createDate = (init: MaybeAccessor<DateInit>): [Accessor<Date>, DateSetter] => {
  const [date, setDate] = createSignal<Date>(() => getDate(access(init)));
  const setter: DateSetter = input => setDate((prev: Date) => getDate(accessWith(input, prev)));
  return [date, setter];
};

/**
 * Creates an autoupdating and reactive `new Date()`
 *
 * @param interval delay in ms for updating the date. Set to `false` to disable autoupdating. *Default = `30000`*
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/date#createDateNow
 *
 * @example
 * ```ts
 * // updates every second:
 * const [now] = createDateNow(1000);
 *
 * // reactive timeout value
 * const [timeout, setTimeout] = createSignal(500);
 * const [now] = createDateNow(timeout);
 *
 * // won't autoupdate:
 * const [now, update] = createDateNow(() => false);
 *
 * // update manually:
 * update()
 * ```
 */
export function createDateNow(
  interval: TimeoutSource = MINUTE / 2,
): [Accessor<Date>, VoidFunction] {
  const [now, update, autoUpdate] = makeDateNow();
  autoUpdate(interval);
  return [now, update];
}

/**
 * `createDateNow`, with the interval effect started separately: its compute reads `interval` as
 * soon as it is created while hydrating (it is transparent), so `createTimeDifferenceFromNow`
 * starts it only once the difference its interval reads exists.
 */
function makeDateNow(): [
  now: Accessor<Date>,
  update: VoidFunction,
  autoUpdate: (interval: TimeoutSource) => void,
] {
  if (isServer) {
    const d = new Date();
    return [() => d, noop, noop];
  }

  const [now, setNow] = createSignal(new Date(), {
    equals: (a, b) => a.getTime() === b.getTime(),
  });
  const update = () => setNow(new Date());

  const autoUpdate = (interval: TimeoutSource) =>
    // Client-only (the server returned above), so it is transparent and takes no hydration
    // id (#1181).
    createEffect(
      () => (typeof interval === "function" ? interval() : interval),
      ms => {
        if (ms === false || ms === 0) return;
        const id = setInterval(update, ms);
        return () => clearInterval(id);
      },
      { transparent: true },
    );

  // The server rendered its own `new Date()`, which the client can't know (Solid doesn't serialize
  // it), and Solid keeps the server-rendered text while hydrating. So once the hydration pass that
  // created it settles (the shell's `hydrate()`, or the streamed boundary that created it), refresh
  // `now`; otherwise the page shows the server's time until the next tick, or for good with
  // updates disabled. It doesn't wait for the whole page: readers that are already interactive
  // switch while other boundaries are still streaming, and a boundary that claims later reads
  // Solid's snapshot of `now` and replays once its claim ends. The refresh has to produce a later
  // time than the hydrating client read, or the text rendered from it doesn't change.
  if (isHydrating()) {
    const hydratedAt = untrack(now).getTime();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      timeout = undefined;
      if (Date.now() > hydratedAt) update();
      else timeout = setTimeout(refresh, 1);
    };
    onClientSettled(refresh);
    onCleanup(() => timeout !== undefined && clearTimeout(timeout));
  }

  return [now, update, autoUpdate];
}

/**
 * Provides a reactive time difference *(in ms)* signal.
 *
 * @param from timestamp `number` | date `string` | `Date` instance;
 * *May be a reactive signal*
 * @param to timestamp `number` | date `string` | `Date` instance;
 * *May be a reactive signal*
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/date#createTimeDifference
 *
 * @example
 * const [target, setTarget] = createSignal(1641408329089)
 * const [diff, { from, to }] = createTimeDifference("2020 1 11", target)
 * diff() // T: number
 * from() // T: Date
 * to() // T: Date
 */
export function createTimeDifference(
  from: MaybeAccessor<DateInit>,
  to: MaybeAccessor<DateInit>,
): [difference: Accessor<number>, extra: { from: Accessor<Date>; to: Accessor<Date> }] {
  const [fromDate] = createDate(from),
    [toDate] = createDate(to);
  const diff = createMemo(() => getDateDifference(fromDate(), toDate()));
  return [diff, { from: fromDate, to: toDate }];
}

/**
 * Provides a autoupdating, reactive time difference *(in ms)* from today *(now)* as a signal.
 *
 * @param to a target timestamp `number` | date `string` | `Date` instance;
 * *May be a reactive signal*
 * @param updateInterval number or a function returning a number of ms to wait before updating the **now**
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/date#createTimeDifferenceFromNow
 *
 * @example
 * const [target, setTarget] = createSignal(1641408329089)
 * const [diff, { target, now, update }] = createTimeDifferenceFromNow(target)
 * diff() // T: number
 * target() // T: Date
 * now() // T: Date
 * // manual update (automatic one can be disabled by passing false)
 * update()
 */
export function createTimeDifferenceFromNow(
  to: MaybeAccessor<DateInit>,
  updateInterval: number | GetUpdateInterval = diff =>
    Math.abs(diff) <= HOUR ? MINUTE / 2 : HOUR / 2,
): [
  difference: Accessor<number>,
  extra: { now: Accessor<Date>; target: Accessor<Date>; update: VoidFunction },
] {
  const [now, update, autoUpdate] = makeDateNow();
  const [diff, { to: target }] = createTimeDifference(now, to);
  autoUpdate(typeof updateInterval === "function" ? () => updateInterval(diff()) : updateInterval);
  return [diff, { update, target, now }];
}

/**
 * Provides a reactive, formatted, autoupdating date difference in relation to **now**.
 *
 * @param to a target timestamp `number` | date `string` | `Date` instance;
 * *May be a reactive signal*
 * @param options
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/date#createTimeAgo
 *
 * @example
 * ```ts
 * const [myDate, setMyDate] = createDate('Jun 28, 2021')
 * const [timeago, { target, now, update, difference }] = createTimeAgo(myDate);
 *
 * timeago() // => 5 months ago
 * difference() // T: number
 * target() // T: Date
 * now() // T: Date
 * // manual update (automatic one can be disabled by passing false)
 * update()
 * ```
 */
export function createTimeAgo(
  to: MaybeAccessor<DateInit>,
  options: TimeAgoOptions = {},
): [
  timeago: Accessor<string>,
  extra: {
    now: Accessor<Date>;
    target: Accessor<Date>;
    update: VoidFunction;
    difference: Accessor<number>;
  },
] {
  const {
    min = MINUTE,
    max = Infinity,
    dateFormatter = formatDate,
    messages,
    relativeFormatter = (a, b, diff) => formatDateRelative(diff, messages),
  } = options;

  const [difference, extra] = createTimeDifferenceFromNow(to, options.interval);

  const timeAgo = createMemo(() => {
    const absDiff = Math.abs(difference());
    if (absDiff < min) return messages?.justNow ?? DEFAULT_MESSAGES.justNow;
    if (absDiff > max) return dateFormatter(extra.target());
    return relativeFormatter(extra.now(), extra.target(), difference());
  });

  return [timeAgo, { ...extra, difference }];
}

/**
 * Provides a reactive broken down time remaining Store.
 * @param from timestamp `number` | date `string` | `Date`;
 * *May be a reactive signal*
 * @param to timestamp `number` | date `string` | `Date`;
 * *May be a reactive signal*
 *
 * **OR**
 *
 * @param difference Time difference between two dates; *May be a reactive signal*
 *
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/date#createCountdown
 * @example
 * const [to, setTo] = createSignal(1641408329089)
 * const countdown = createCountdown("2020 1 11", to)
 *
 * countdown.minutes // e.g. 5
 * countdown.hours // e.g. 1
 * countdown.seconds // e.g. 48
 */
export function createCountdown(
  from: MaybeAccessor<DateInit>,
  to: MaybeAccessor<DateInit>,
): Store<Countdown>;
export function createCountdown(difference: Accessor<number>): Store<Countdown>;
export function createCountdown(
  a: MaybeAccessor<DateInit> | Accessor<number>,
  b?: MaybeAccessor<DateInit>,
): Store<Countdown> {
  let difference: Accessor<number>;
  if (b !== undefined) difference = createTimeDifference(a, b)[0];
  else difference = a as Accessor<number>;
  // A derived store recomputes from `difference()` on its own, so no setter ever runs —
  // which also keeps it pure during a server render (`SERVER_WRITE`).
  const [countdown] = createStore<Countdown>(
    draft => {
      Object.assign(draft, getCountdown(difference()));
    },
    getCountdown(untrack(difference)),
  );
  return countdown;
}

/**
 * Provides a reactive, autoupdating *(from **now**)*, broken down "time remaining" as a Store.
 * @param to a target timestamp `number` | date `string` | `Date`;
 * *May be a reactive signal*
 * @param updateInterval number or a function returning a number of ms to wait before updating the **now**. Defaults to one second.
 *
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/date#createCountdownFromNow
 * @example
 * // target date may be reactive
 * const [to, setTo] = createSignal(1641408329089)
 * const [countdown, { now, target, update }] = createCountdownFromNow(to, 500)
 *
 * countdown.minutes // e.g. 5
 * countdown.hours // e.g. 1
 * countdown.seconds // e.g. 48
 *
 * target() // T: Date
 * now() // T: Date
 * // manual update (automatic one can be disabled by passing false)
 * update()
 */
export function createCountdownFromNow(
  to: MaybeAccessor<DateInit>,
  updateInterval: TimeoutSource | GetUpdateInterval = 1000,
): [
  countdown: Store<Countdown>,
  extra: { now: Accessor<Date>; target: Accessor<Date>; update: VoidFunction },
] {
  const [difference, extra] = createTimeDifferenceFromNow(to, updateInterval);
  const countdown = createCountdown(difference);
  return [countdown, extra];
}
