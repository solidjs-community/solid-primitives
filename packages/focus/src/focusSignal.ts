import { type Accessor, createEffect, createSignal, untrack } from "solid-js";
import { createOwner } from "solid-js/internal";
import { isServer } from "@solidjs/web";
import {
  type FalsyValue,
  type MaybeAccessor,
  access,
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
  if (isServer) {
    // Match the one effect owner the client creates, keeping hydration ids aligned.
    createOwner();
    return () => false;
  }
  const [isActive, setIsActive] = createSignal(false, INTERNAL_OPTIONS);
  createEffect(
    // Track signal-backed targets here, but don't rely on the value: compute runs
    // during setup, before a JSX ref has been assigned.
    () => void access(target),
    () => {
      // apply runs after mount, so a plain `let` ref is assigned by now.
      const el = untrack(() => access(target));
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
  );
  return isActive;
}
