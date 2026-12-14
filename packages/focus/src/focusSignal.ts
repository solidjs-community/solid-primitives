import { type Accessor, createEffect, createSignal, isHydrating, untrack } from "solid-js";
import { isServer } from "@solidjs/web";
import {
  type FalsyValue,
  type MaybeAccessor,
  access,
  createHydrationEndTracker,
  createHydrationSettled,
  INTERNAL_OPTIONS,
} from "@solid-primitives/utils";
import { makeEventListener } from "@solid-primitives/event-listener";

/**
 * Attaches "blur" and "focus" event listeners to the element.
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/focus#makeFocusListener
 * @param target element
 * @param callback handle focus change
 * @param useCapture activates capturing, which allows to listen on events at the root that don't support bubbling.
 * @returns function for clearing event listeners
 * @example
 * const [isFocused, setIsFocused] = createSignal(false)
 * const clear = makeFocusListener(el, focused => setIsFocused(focused));
 * // remove listeners (happens also on cleanup)
 * clear();
 */
export function makeFocusListener(
  target: Element,
  callback: (isActive: boolean) => void,
  useCapture = true,
): VoidFunction {
  if (isServer) {
    return () => {};
  }
  const clear1 = makeEventListener(target, "blur", callback.bind(undefined, false), useCapture);
  const clear2 = makeEventListener(target, "focus", callback.bind(undefined, true), useCapture);
  return () => (clear1(), clear2());
}

/**
 * Provides a signal representing element's focus state.
 *
 * When given an accessor, the target is resolved after the component mounts, so a
 * plain `let` ref (`createFocusSignal(() => el)`) works. Accessors that read signals
 * are tracked: switching to a new target moves the listeners and re-reads its state.
 *
 * @param target element or a reactive function returning one
 * @returns boolean signal representing element's focus state
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/focus#createFocusSignal
 * @example
 * const isFocused = createFocusSignal(() => el)
 * isFocused() // T: boolean
 */
export function createFocusSignal(target: MaybeAccessor<Element | FalsyValue>): Accessor<boolean> {
  // The server stub creates no reactive nodes, and the client effect is transparent, so neither
  // side takes a hydration id (#1181).
  if (isServer) return () => false;
  const [isActive, setIsActive] = createSignal(false, INTERNAL_OPTIONS);
  // Bumped to re-run compute once a plain ref has been assigned (see below).
  const [refreshed, refresh] = createSignal(0, INTERNAL_OPTIONS);
  let retried = false;
  createEffect(
    // compute runs during setup, before a JSX ref has been assigned.
    () => (refreshed(), access(target)),
    tracked => {
      // apply runs after mount, so a plain `let` ref is assigned by now.
      const el = untrack(() => access(target));
      if (el !== tracked && !retried) {
        // compute saw the target before the ref was assigned, so it may have short-circuited
        // past signals in the expression (e.g. `() => ref && enabled()`). Re-run it so they're tracked.
        retried = true;
        refresh(n => n + 1);
      } else if (el === tracked) retried = false;
      if (!el) {
        setIsActive(false);
        return;
      }
      setIsActive(document.activeElement === el);
      const onFocus = () => setIsActive(true);
      const onBlur = () => setIsActive(false);
      el.addEventListener("focus", onFocus, true);
      el.addEventListener("blur", onBlur, true);
      return () => {
        el.removeEventListener("focus", onFocus, true);
        el.removeEventListener("blur", onBlur, true);
      };
    },
    { transparent: true },
  );
  // The server rendered `false`. While hydrating, keep reading that (the element may already have
  // focus); `settled()` is tracked so readers re-run with the live state once hydration ends.
  // `isHydrating()` covers a signal created outside hydration (e.g. in a module-level root), whose
  // `settled()` is always true: there the read tracks the hydration end, so readers still re-run
  // with the live state when it ends.
  const settled = createHydrationSettled();
  const trackHydrationEnd = createHydrationEndTracker();
  return () => {
    const active = isActive();
    if (!settled()) return false;
    if (isHydrating()) {
      trackHydrationEnd();
      return false;
    }
    return active;
  };
}
