import {
  type Many,
  type MaybeAccessor,
  access,
  asArray,
  INTERNAL_OPTIONS,
  tryOnCleanup,
} from "@solid-primitives/utils";
import { type Accessor, createEffect, createRenderEffect, createSignal, untrack } from "solid-js";
import { isServer } from "@solidjs/web";
import type {
  EventListenerDirectiveProps,
  EventMapOf,
  TargetWithEventMap,
  EventListenerOptions,
} from "./types.ts";

/**
 * Creates an event listener, that will be automatically disposed on cleanup.
 * @param target - ref to HTMLElement, EventTarget
 * @param type - name of the handled event
 * @param handler - event handler
 * @param options - addEventListener options
 * @returns Function clearing all event listeners form targets
 * @see https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/event-listener#makeEventListener
 * @example
 * const clear = makeEventListener(element, 'click', e => { ... }, { passive: true })
 * // remove listener (will also happen on cleanup)
 * clear()
 */

// DOM Events
export function makeEventListener<
  Target extends TargetWithEventMap,
  EventMap extends EventMapOf<Target>,
  EventType extends keyof EventMap,
>(
  target: Target,
  type: EventType,
  handler: (event: EventMap[EventType]) => void,
  options?: EventListenerOptions,
): VoidFunction;

// Custom Events
export function makeEventListener<
  EventMap extends Record<string, Event>,
  EventType extends keyof EventMap = keyof EventMap,
>(
  target: EventTarget,
  type: EventType,
  handler: (event: EventMap[EventType]) => void,
  options?: EventListenerOptions,
): VoidFunction;

export function makeEventListener(
  target: EventTarget,
  type: string,
  handler: (event: Event) => void,
  options?: EventListenerOptions,
): VoidFunction {
  target?.addEventListener?.(type, handler, options);
  return tryOnCleanup(target?.removeEventListener?.bind(target, type, handler, options));
}

const isSame = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Creates a reactive event listener, that will be automatically disposed on cleanup,
 * and can take reactive arguments to attach listeners to new targets once changed.
 * @param target - ref to HTMLElement, EventTarget or Array thereof. An accessor runs several times
 * on mount and on every update, so it should be cheap and free of side effects.
 * @param type - name of the handled event
 * @param handler - event handler
 * @param options - addEventListener options
 * @see https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/event-listener#createEventListener
 * @example
 * const [targets, setTargets] = createSignal([element])
 * createEventListener(targets, 'click', e => { ... }, { passive: true })
 * setTargets([]) // <- removes listeners from previous target
 * setTargets([element, button]) // <- adds listeners to new targets
 */

// DOM Events
export function createEventListener<
  Target extends TargetWithEventMap,
  EventMap extends EventMapOf<Target>,
  EventType extends keyof EventMap,
>(
  target: MaybeAccessor<Many<Target | undefined>>,
  type: MaybeAccessor<Many<EventType>>,
  handler: (event: EventMap[EventType]) => void,
  options?: EventListenerOptions,
): void;

// Custom Events
export function createEventListener<
  EventMap extends Record<string, Event>,
  EventType extends keyof EventMap = keyof EventMap,
>(
  target: MaybeAccessor<Many<EventTarget | undefined>>,
  type: MaybeAccessor<Many<EventType>>,
  handler: (event: EventMap[EventType]) => void,
  options?: EventListenerOptions,
): void;

export function createEventListener(
  targets: MaybeAccessor<Many<EventTarget | undefined>>,
  type: MaybeAccessor<Many<string>>,
  handler: (event: Event) => void,
  options?: EventListenerOptions,
): void {
  // Client-only (see CONTRIBUTING.md "Hydration Safety"): the server creates nothing, and the
  // effect below is `transparent`, so it takes no hydration id and later siblings keep theirs.
  if (isServer) return;

  type State = { els: EventTarget[]; types: string[] };

  const getEls = (): EventTarget[] => asArray(access(targets)).filter(x => !!x);

  const compute = (): State => ({
    els: getEls(),
    types: asArray(access(type)),
  });

  const apply = ({ els, types }: State) => {
    const cleanups: VoidFunction[] = [];
    for (const el of els)
      for (const t of types) {
        el.addEventListener(t, handler, options);
        cleanups.push(el.removeEventListener.bind(el, t, handler, options));
      }
    return () => cleanups.forEach(c => c());
  };

  // if the target prop is NOT an accessor, the event listeners can be added right away
  if (typeof targets !== "function") {
    createRenderEffect(compute, apply, { transparent: true });
    return;
  }

  // if the target is an accessor the listeners will be added on the first effect (after mount)
  // so that when passed a jsx ref it will be available

  // Bumped to re-run compute once a plain ref has been assigned (see below).
  const [refreshed, refresh] = createSignal(0, INTERNAL_OPTIONS);
  let mounted = false;
  let onlyTrack = false;
  let retried = false;
  let attached: State | undefined;
  let detach: VoidFunction | undefined;
  tryOnCleanup(() => detach?.());
  createEffect(
    // compute runs during setup, before a JSX ref has been assigned.
    () => (refreshed(), compute()),
    state => {
      // A re-run that only picks up signals leaves the listeners as they are. Adding them again
      // would bring back a `once` listener that has already been called.
      const keep =
        onlyTrack &&
        attached &&
        isSame(attached.els, state.els) &&
        isSame(attached.types, state.types);
      onlyTrack = false;
      if (!keep) {
        detach?.();
        attached = state;
        detach = apply(state);
      }
      // A plain ref can also change after mount, e.g. inside a <Show> that opens later.
      let changed = true;
      try {
        changed = !isSame(untrack(getEls), state.els);
      } catch {
        // An async signal behind the ref isn't ready. The tracked re-run waits for it.
      }
      if (mounted && changed && !retried) {
        onlyTrack = true;
        refresh(n => n + 1);
      }
      retried = changed;
    },
    { transparent: true },
  );
  // Runs after mount, so a plain `let` ref is assigned by now. Re-run compute to pick it up, along
  // with any signals the accessor didn't reach before (e.g. `() => ref && enabled()`). This is a
  // separate effect, so the one above doesn't re-run because of its own write.
  createEffect(
    () => {},
    () => {
      mounted = onlyTrack = true;
      refresh(n => n + 1);
    },
    { transparent: true },
  );
}

// Possible targets prop shapes:
// el
// () => el
// [el, el]
// () => [el, el]

/**
 * Provides an reactive signal of last captured event.
 *
 * @param target - ref to HTMLElement, EventTarget or Array thereof
 * @param type - name of the handled event
 * @param options - addEventListener options
 *
 * @returns Signal of last captured event & function clearing all event listeners
 *
 * @see https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/event-listener#createEventSignal
 *
 * @example
 * const lastEvent = createEventSignal(el, 'click', { passive: true })
 *
 * createEffect(
 *   () => lastEvent(),
 *   event => console.log(event),
 * );
 */

// DOM Events
export function createEventSignal<
  Target extends TargetWithEventMap,
  EventMap extends EventMapOf<Target>,
  EventType extends keyof EventMap,
>(
  target: MaybeAccessor<Many<Target>>,
  type: MaybeAccessor<Many<EventType>>,
  options?: EventListenerOptions,
): Accessor<EventMap[EventType]>;

// Custom Events
export function createEventSignal<
  EventMap extends Record<string, Event>,
  EventType extends keyof EventMap = keyof EventMap,
>(
  target: MaybeAccessor<Many<EventTarget>>,
  type: MaybeAccessor<Many<EventType>>,
  options?: EventListenerOptions,
): Accessor<EventMap[EventType]>;

export function createEventSignal(
  target: MaybeAccessor<Many<EventTarget>>,
  type: MaybeAccessor<Many<string>>,
  options?: EventListenerOptions,
): Accessor<Event | undefined> {
  if (isServer) {
    return () => undefined;
  }
  const [lastEvent, setLastEvent] = createSignal<Event>();
  createEventListener(target, type, setLastEvent, options);
  return lastEvent;
}

/**
 * Ref factory (directive) form. Creates an event listener on the element it is applied to,
 * disposed with the calling component. Props may be an accessor to swap handlers on the fly.
 *
 * @param props `[eventType, handler, options]`, or an accessor returning it
 * @returns a ref callback
 *
 * @example
 * <button ref={eventListener(["click", () => {...}])}>Click me!</button>
 * // reactive props — the listener is re-attached when they change
 * <button ref={eventListener(() => ["click", handler()])}>Click me!</button>
 */
export function eventListener(
  props: MaybeAccessor<EventListenerDirectiveProps>,
): (target: EventTarget) => void;
/**
 * Directive form kept from 1.x (`use:eventListener`). Prefer the ref-factory form.
 *
 * @param target element to listen on
 * @param props accessor returning `[eventType, handler, options]`
 */
export function eventListener(
  target: EventTarget,
  props: Accessor<EventListenerDirectiveProps>,
): void;
export function eventListener(
  a: EventTarget | MaybeAccessor<EventListenerDirectiveProps>,
  b?: Accessor<EventListenerDirectiveProps>,
): ((target: EventTarget) => void) | void {
  if (b !== undefined) {
    // Client-only, like every path below: the server creates no effect (it would take a
    // hydration id the transparent client effect doesn't).
    if (isServer) return;
    const target = a as EventTarget;
    createEffect(
      b,
      ([type, handler, options]) => {
        target.addEventListener(type, handler, options);
        return () => target.removeEventListener(type, handler, options);
      },
      { transparent: true },
    );
    return;
  }
  if (isServer) return () => {};
  // Setup phase (owned): the effect is created here, in the calling component, so it is
  // disposed with it. The ref callback below runs unowned and only captures the element.
  const [target, setTarget] = createSignal<EventTarget | undefined>(undefined, {
    ownedWrite: true,
  });
  createEffect(
    () => [target(), access(a as MaybeAccessor<EventListenerDirectiveProps>)] as const,
    ([el, [type, handler, options]]) => {
      if (!el) return;
      el.addEventListener(type, handler, options);
      return () => el.removeEventListener(type, handler, options);
    },
    { transparent: true },
  );
  return (el: EventTarget) => {
    setTarget(el);
  };
}

// // /* TypeCheck */
// const mouseHandler = (e: MouseEvent) => {};
// const touchHandler = (e: TouchEvent) => {};
// const el = document.createElement("div");
// // dom events
// createEventListener(window as Window | undefined, "mousemove", mouseHandler);
// createEventListener(document, "touchstart", touchHandler);
// createEventListener(el, "mousemove", mouseHandler);
// createEventListener(() => el, "touchstart", touchHandler);
// const mouseSignal = createEventSignal(window, "mousemove");
// const touchSignal = createEventSignal(() => document, "touchstart");
// // custom events
// createEventListener<{ test: MouseEvent }>(window, "test", mouseHandler);
// createEventListener<{ test: Event; custom: MouseEvent }, "custom">(
//   () => el,
//   "custom",
//   mouseHandler
// );
// createEventListener<{ test: Event }>(new EventTarget(), "test", () => console.log("test"));
// const testSignal = createEventSignal<{ test: MouseEvent }>(window, "test");
// const customSignal = createEventSignal<{ test: Event; custom: MouseEvent }, "custom">(
//   () => document,
//   "custom"
// );
// // directive
// eventListener(el, () => ["mousemove", mouseHandler, { passive: true }]);
// eventListener(el, () => ["custom", e => {}]);
