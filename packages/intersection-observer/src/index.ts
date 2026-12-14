import {
  onCleanup,
  createSignal,
  createEffect,
  createStore,
  runWithOwner,
  untrack,
  DEV,
  NotReadyError,
  isHydrating,
  onHydrationEnd,
} from "solid-js";
import type { Accessor } from "solid-js";
import { isServer } from "@solidjs/web";
import {
  access,
  type FalsyValue,
  type MaybeAccessor,
  handleDiffArray,
  createHydrationSettled,
} from "@solid-primitives/utils";

/**
 * For a primitive created outside hydration (e.g. in a module-level root), `createHydrationSettled()`
 * is always true and `isHydrating()` isn't reactive, so a reader served the server's value while
 * hydrating would never re-run if no other source changes. Call the returned function from such a
 * read: it tracks a plain signal (no hydration id) bumped once hydration ends.
 */
function createHydrationEndTracker(): () => void {
  const [ended, setEnded] = createSignal(false);
  let registered = false,
    disposed = false;
  onCleanup(() => (disposed = true));
  return () => {
    ended();
    if (registered) return;
    registered = true;
    onHydrationEnd(() => {
      if (!disposed) runWithOwner(null as any, () => setEnded(true));
    });
  };
}

// Sentinel for the "not yet observed" pending state.
const NOT_SET: unique symbol = Symbol();

/**
 * Re-exported from `solid-js`. `isVisible()`/`createVisibilityObserver()` throw this before the
 * first IntersectionObserver callback has fired, so `<Loading>` boundaries can catch it (they
 * check `instanceof` against this exact class — a locally-defined lookalike class would not be
 * recognized and would crash rendering instead of showing the Loading fallback).
 */
export { NotReadyError };

export type AddIntersectionObserverEntry = (el: Element) => void;
export type RemoveIntersectionObserverEntry = (el: Element) => void;

export type EntryCallback = (
  entry: IntersectionObserverEntry,
  instance: IntersectionObserver,
) => void;

/**
 * Curried ref-callback form: `add(callback)` returns `(el) => void` for use as
 * a Solid `ref`. Direct imperative form: `add(el, callback)`.
 */
export type AddViewportObserverEntry = {
  (el: Element, callback: MaybeAccessor<EntryCallback>): void;
  (callback: MaybeAccessor<EntryCallback>): (el: Element) => void;
};
export type RemoveViewportObserverEntry = (el: Element) => void;

export type CreateViewportObserverReturnValue = [
  AddViewportObserverEntry,
  {
    remove: RemoveViewportObserverEntry;
    start: () => void;
    stop: () => void;
    instance: IntersectionObserver;
  },
];

function observe(el: Element, instance: IntersectionObserver): void {
  if (DEV && el instanceof HTMLElement && el.style.display === "contents") {
    // oxlint-disable-next-line no-console
    console.warn(
      `[@solid-primitives/intersection-observer] IntersectionObserver is not able to observe elements with 'display: "contents"' style:`,
      el,
    );
  }
  instance.observe(el);
}

export function makeIntersectionObserver(
  elements: Element[],
  onChange: IntersectionObserverCallback,
  options?: IntersectionObserverInit,
): {
  add: AddIntersectionObserverEntry;
  remove: RemoveIntersectionObserverEntry;
  start: VoidFunction;
  reset: VoidFunction;
  stop: VoidFunction;
  instance: IntersectionObserver;
} {
  if (isServer)
    return {
      add: () => void 0,
      remove: () => void 0,
      start: () => void 0,
      reset: () => void 0,
      stop: () => void 0,
      instance: {} as unknown as IntersectionObserver,
    };

  const instance = new IntersectionObserver(onChange, options);
  const add: AddIntersectionObserverEntry = el => observe(el, instance);
  const remove: RemoveIntersectionObserverEntry = el => instance.unobserve(el);
  const start = () => elements.forEach(add);
  const reset = () => instance.takeRecords().forEach(el => remove(el.target));
  start();
  return { add, remove, start, stop: onCleanup(() => instance.disconnect()), reset, instance };
}

/**
 * Creates a reactive Intersection Observer primitive. Returns a tuple of:
 * - A store array of {@link IntersectionObserverEntry} objects, one slot per
 *   element, updated in place whenever that element's intersection state changes.
 * - `isVisible(el)` — a pending-aware accessor that throws `NotReadyError` until
 *   the first observation fires for that element (integrates with `<Loading>`),
 *   then returns `entry.isIntersecting` reactively. While hydrating (until
 *   hydration settles) it returns `false`, the server's value; an element read
 *   then keeps returning `false`, to any reader, until it is first observed.
 *
 * @example
 * ```tsx
 * const [entries, isVisible] = createIntersectionObserver(elements);
 *
 * // In JSX — Loading shows fallback until first observation:
 * <Loading fallback={<p>Checking…</p>}>
 *   <Show when={isVisible(el)}><p>Visible!</p></Show>
 * </Loading>
 * ```
 */
export function createIntersectionObserver(
  elements: Accessor<Element[]>,
  options?: MaybeAccessor<IntersectionObserverInit>,
): readonly [entries: readonly IntersectionObserverEntry[], isVisible: (el: Element) => boolean] {
  if (isServer) return [[], () => false] as const;

  // The server rendered `isVisible(el)` as `false`. Until hydration settles (streamed <Loading>
  // boundaries included), and in any read made while Solid claims server-rendered DOM, return
  // that, even for elements already reported, so the client matches the server. An element read
  // then keeps `false` until the observer reports it, instead of suspending into a <Loading>
  // fallback in place of the server-rendered content. Elements first read later suspend, as in a
  // client-only app.
  const settled = createHydrationSettled();
  const trackHydrationEnd = createHydrationEndTracker();
  const servedServerValue = new WeakSet<Element>();
  const [entries, setEntries] = createStore<IntersectionObserverEntry[]>([]);
  // Bumped on every observer report. An element without an entry yet has no store slot to
  // subscribe to, so its readers track this instead and re-run once it is first reported.
  const [observed, setObserved] = createSignal(0);
  const indexMap = new WeakMap<Element, number>();
  let nextIdx = 0;
  let trackedEls: Element[] = [];

  const ioCallback: IntersectionObserverCallback = newEntries => {
    for (const entry of newEntries) {
      let idx = indexMap.get(entry.target);
      if (idx === undefined) {
        idx = nextIdx++;
        indexMap.set(entry.target, idx);
      }
      const frozen = Object.freeze({ ...entry });
      runWithOwner(null as any, () => {
        setEntries(draft => {
          draft[idx] = frozen as any;
          if (idx >= draft.length) draft.length = idx + 1;
        });
      });
    }
    // Wakes readers of elements that had no entry yet (see isVisible).
    runWithOwner(null as any, () => setObserved(n => n + 1));
  };

  let io = new IntersectionObserver(
    ioCallback,
    untrack(() => access(options)),
  );
  onCleanup(() => io.disconnect());

  if (typeof options === "function") {
    createEffect(
      options,
      (opts: IntersectionObserverInit) => {
        io.disconnect();
        io = new IntersectionObserver(ioCallback, opts);
        trackedEls.forEach(el => observe(el, io));
      },
      { transparent: true },
    );
  }

  createEffect(
    () => elements(),
    (list: Element[], prev: Element[] = []) => {
      handleDiffArray(
        list,
        prev,
        el => observe(el, io),
        el => io.unobserve(el),
      );
      trackedEls = list;
    },
    { transparent: true },
  );

  // Reads the entry for the given element from the store. Throws NotReadyError
  // until the IO has fired for that element — integrates with <Loading> — or,
  // until hydration settles, returns the server's `false`.
  // When called inside a reactive scope, tracks the store slot reactively.
  const isVisible = (el: Element): boolean => {
    // `settled()` is tracked, so readers re-run with the live value once hydration settles.
    // `isHydrating()` covers an observer created outside hydration (e.g. in a module-level root),
    // whose `settled()` is always true: its readers re-run when hydration ends, or on a report.
    if (!settled() || isHydrating()) {
      if (isHydrating()) trackHydrationEnd();
      observed();
      servedServerValue.add(el);
      return false;
    }
    const idx = indexMap.get(el);
    if (idx === undefined || !entries[idx]) {
      observed();
      // Once served, keep `false` until the report rather than going pending at settle: inside a
      // revealed <Loading>, Solid would hold the effect that starts observing the element until
      // the pending read resolves, which then never happens.
      if (servedServerValue.has(el)) return false;
      throw new NotReadyError("Element has not yet been observed");
    }
    return entries[idx].isIntersecting;
  };

  return [entries, isVisible] as const;
}

/**
 * Creates a more advanced viewport observer for complex tracking with multiple
 * objects in a single IntersectionObserver instance.
 *
 * The `add` function has two forms:
 * - `add(el, callback)` — imperative: register element directly.
 * - `add(callback)` — returns a ref callback `(el) => void` for use as
 *   `ref={add(e => ...)}` in JSX. Replaces the old `use:intersectionObserver` directive.
 *
 * @example
 * ```tsx
 * const [add, { remove, start, stop, instance }] = createViewportObserver(els, (e) => {...});
 * add(el, e => console.log(e.isIntersecting))
 *
 * // ref usage (replaces old use: directive):
 * const [add] = createViewportObserver()
 * <div ref={add(e => console.log(e.isIntersecting))}></div>
 * ```
 */
export function createViewportObserver(
  elements: MaybeAccessor<Element[]>,
  callback: EntryCallback,
  options?: IntersectionObserverInit,
): CreateViewportObserverReturnValue;

export function createViewportObserver(
  initial: MaybeAccessor<[Element, EntryCallback][]>,
  options?: IntersectionObserverInit,
): CreateViewportObserverReturnValue;

export function createViewportObserver(
  options?: IntersectionObserverInit,
): CreateViewportObserverReturnValue;

export function createViewportObserver(...a: any) {
  if (isServer) {
    return [() => void 0, { start: () => void 0, stop: () => void 0 }];
  }

  let initial: [Element, EntryCallback][] = [];
  let options: IntersectionObserverInit = {};
  if (Array.isArray(a[0]) || a[0] instanceof Function) {
    if (a[1] instanceof Function) {
      initial = access<Element[]>(a[0]).map(el => [el, a[1]]);
      options = a[2];
    } else {
      initial = access(a[0]);
      options = a[1];
    }
  } else options = a[0];

  const callbacks = new WeakMap<Element, MaybeAccessor<EntryCallback>>();
  const onChange: IntersectionObserverCallback = (entries, instance) =>
    entries.forEach(entry => {
      const cb = callbacks.get(entry.target)?.(entry, instance);
      cb instanceof Function && cb(entry, instance);
    });

  const { add, remove, stop, instance } = makeIntersectionObserver([], onChange, options);

  const addEntry: AddViewportObserverEntry = (
    elOrCallback: Element | MaybeAccessor<EntryCallback>,
    callback?: MaybeAccessor<EntryCallback>,
  ): any => {
    if (elOrCallback instanceof Element) {
      add(elOrCallback);
      callbacks.set(elOrCallback, callback!);
    } else {
      // Curried ref form: add(callback) → ref callback (el) => void
      return (el: Element) => {
        add(el);
        callbacks.set(el, elOrCallback);
      };
    }
  };

  const removeEntry: RemoveViewportObserverEntry = el => {
    callbacks.delete(el);
    remove(el);
  };
  const start = () => initial.forEach(([el, cb]) => addEntry(el, cb));
  createEffect(
    () => {},
    () => {
      start();
    },
    { transparent: true },
  );
  return [addEntry, { remove: removeEntry, start, stop, instance }];
}

export type VisibilitySetter<Ctx extends {} = {}> = (
  entry: IntersectionObserverEntry,
  context: Ctx & { visible: boolean },
) => boolean;

/**
 * Creates a reactive signal that changes when a single element's visibility changes.
 *
 * When `initialValue` is omitted, `visible()` throws `NotReadyError` until the
 * first IntersectionObserver callback fires — integrates with `<Loading>` for a
 * natural loading fallback. While hydrating (until hydration settles) it returns
 * the server's value instead; once read then, it keeps returning `false`, to any
 * reader, until the first observation:
 *
 * ```tsx
 * const visible = createVisibilityObserver(() => el)
 *
 * <Loading fallback={<p>Checking…</p>}>
 *   <Show when={visible()} fallback={<p>Hidden</p>}>
 *     <p>Visible!</p>
 *   </Show>
 * </Loading>
 * ```
 *
 * Provide `initialValue` to opt out of the pending state and start with a known value:
 *
 * ```tsx
 * const visible = createVisibilityObserver(() => el, { initialValue: false })
 * // visible() === false immediately
 * ```
 *
 * @param element - The element to observe; may be `Accessor<Element | FalsyValue>` or a plain `Element`.
 * @param options - IntersectionObserver options plus optional `initialValue`.
 * @param setter - Optional custom setter controlling the signal value.
 */
export function createVisibilityObserver(
  element: Accessor<Element | FalsyValue> | Element,
  options?: IntersectionObserverInit & { initialValue?: boolean },
  setter?: MaybeAccessor<VisibilitySetter>,
): Accessor<boolean> {
  if (isServer) return () => options?.initialValue ?? false;

  // rawVisible tracks the actual observed value; NOT_SET means "first IO hasn't fired yet".
  const [rawVisible, setRawVisible] = createSignal<boolean | typeof NOT_SET>(
    options?.initialValue !== undefined ? options.initialValue : NOT_SET,
    { ownedWrite: true },
  );
  // The server rendered `initialValue ?? false`: every read while hydrating returns that, and
  // without `initialValue`, once read then, the accessor keeps returning `false` (to any reader)
  // until the first observation, as `isVisible` does per element.
  const settled = createHydrationSettled();
  const trackHydrationEnd = createHydrationEndTracker();
  let servedServerValue = false;

  // Plain accessor — reading rawVisible() inside a reactive scope is tracked normally.
  // Throwing from a plain function (not a computed signal) avoids caching issues
  // when called outside a reactive scope between state transitions.
  const visible = (): boolean => {
    // As in `isVisible`: `settled()` is tracked, and `isHydrating()` covers an observer created
    // outside hydration, whose readers re-run when hydration ends or on the first observation.
    if (!settled() || isHydrating()) {
      if (isHydrating()) trackHydrationEnd();
      rawVisible();
      servedServerValue = true;
      return options?.initialValue ?? false;
    }
    const val = rawVisible();
    if (val === NOT_SET) {
      if (servedServerValue) return false;
      throw new NotReadyError("Visibility not yet observed");
    }
    return val;
  };

  // access(setter) called once so factory setters (withOccurrence, withDirection)
  // create their per-element closure exactly once.
  const setterFn = setter ? access(setter) : null;
  const entryCallback: EntryCallback = setterFn
    ? entry => {
        const prev = untrack(rawVisible);
        setRawVisible(setterFn(entry, { visible: prev === NOT_SET ? false : prev }));
      }
    : entry => setRawVisible(entry.isIntersecting);

  const io = new IntersectionObserver((newEntries, instance) => {
    for (const entry of newEntries) entryCallback(entry, instance);
  }, options);
  onCleanup(() => io.disconnect());

  let prevEl: Element | FalsyValue;

  if (!(element instanceof Element)) {
    createEffect(
      () => element(),
      (el: Element | FalsyValue) => {
        if (el === prevEl) return;
        if (prevEl) io.unobserve(prevEl);
        if (el) observe(el, io);
        prevEl = el;
      },
      { transparent: true },
    );
  } else {
    observe(element, io);
    prevEl = element;
  }

  onCleanup(() => {
    if (prevEl) io.unobserve(prevEl);
  });

  return visible;
}

export const Occurrence = {
  Entering: "Entering",
  Leaving: "Leaving",
  Inside: "Inside",
  Outside: "Outside",
} as const;
export type Occurrence = (typeof Occurrence)[keyof typeof Occurrence];

/**
 * Calculates the occurrence of an element in the viewport.
 */
export function getOccurrence(
  isIntersecting: boolean,
  prevIsIntersecting: boolean | undefined,
): Occurrence {
  return isIntersecting
    ? prevIsIntersecting
      ? Occurrence.Inside
      : Occurrence.Entering
    : prevIsIntersecting === true
      ? Occurrence.Leaving
      : Occurrence.Outside;
}

/**
 * A visibility setter factory providing occurrence context — `"Entering"`,
 * `"Leaving"`, `"Inside"`, or `"Outside"`.
 *
 * @example
 * ```ts
 * const visible = createVisibilityObserver(el, { threshold: 0.8 },
 *   withOccurrence((entry, { occurrence }) => {
 *     console.log(occurrence);
 *     return entry.isIntersecting;
 *   })
 * );
 * ```
 */
export function withOccurrence<Ctx extends {}>(
  setter: MaybeAccessor<VisibilitySetter<Ctx & { occurrence: Occurrence }>>,
): () => VisibilitySetter<Ctx> {
  if (isServer) return () => () => false;
  return () => {
    let prevIntersecting: boolean | undefined;
    const cb = access(setter);
    return (entry, ctx) => {
      const { isIntersecting } = entry;
      const occurrence = getOccurrence(isIntersecting, prevIntersecting);
      prevIntersecting = isIntersecting;
      return cb(entry, { ...ctx, occurrence });
    };
  };
}

export const DirectionX = {
  Left: "Left",
  Right: "Right",
  None: "None",
} as const;
export type DirectionX = (typeof DirectionX)[keyof typeof DirectionX];

export const DirectionY = {
  Top: "Top",
  Bottom: "Bottom",
  None: "None",
} as const;
export type DirectionY = (typeof DirectionY)[keyof typeof DirectionY];

/**
 * Calculates the scroll direction of an element based on bounding rect changes.
 */
export function getDirection(
  rect: DOMRectReadOnly,
  prevRect: DOMRectReadOnly | undefined,
  intersecting: boolean,
): { directionX: DirectionX; directionY: DirectionY } {
  let directionX: DirectionX = DirectionX.None;
  let directionY: DirectionY = DirectionY.None;
  if (!prevRect) return { directionX, directionY };
  if (rect.top < prevRect.top) directionY = intersecting ? DirectionY.Bottom : DirectionY.Top;
  else if (rect.top > prevRect.top) directionY = intersecting ? DirectionY.Top : DirectionY.Bottom;
  if (rect.left > prevRect.left) directionX = intersecting ? DirectionX.Left : DirectionX.Right;
  else if (rect.left < prevRect.left)
    directionX = intersecting ? DirectionX.Right : DirectionX.Left;
  return { directionX, directionY };
}

/**
 * A visibility setter factory providing scroll direction context — `"Left"`,
 * `"Right"`, `"Top"`, `"Bottom"`, or `"None"`.
 *
 * @example
 * ```ts
 * const visible = createVisibilityObserver(el, { threshold: 0.8 },
 *   withDirection((entry, { directionY, directionX, visible }) => {
 *     if (!entry.isIntersecting && directionY === "Top" && visible) return true;
 *     return entry.isIntersecting;
 *   })
 * );
 * ```
 */
export function withDirection<Ctx extends {}>(
  callback: MaybeAccessor<
    VisibilitySetter<Ctx & { directionX: DirectionX; directionY: DirectionY }>
  >,
): () => VisibilitySetter<Ctx> {
  if (isServer) return () => () => false;
  return () => {
    let prevBounds: DOMRectReadOnly | undefined;
    const cb = access(callback);
    return (entry, ctx) => {
      const { boundingClientRect } = entry;
      const direction = getDirection(boundingClientRect, prevBounds, entry.isIntersecting);
      prevBounds = boundingClientRect;
      return cb(entry, { ...ctx, ...direction });
    };
  };
}
