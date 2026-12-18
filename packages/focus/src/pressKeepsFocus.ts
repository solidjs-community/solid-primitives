import { onCleanup } from "solid-js";
import { isServer } from "@solidjs/web";
import { access, tryOnCleanup, type MaybeAccessor } from "@solid-primitives/utils";
import { isTextEntry } from "./textEntry.ts";

export interface PressKeepsFocusOptions {
  /** Set to `false` to temporarily disable the behavior. Read when a press happens. @default true */
  enabled?: MaybeAccessor<boolean>;
  /**
   * Additional opt-out. Return `true` for pressed targets that should keep the default
   * behavior (and therefore take the focus). Text inputs, textareas, selects and
   * `contenteditable` hosts are always opted out.
   */
  ignore?: (target: Element) => boolean;
  /**
   * Only prevent the focus change while some element holds the focus (i.e. `document.activeElement`
   * is not `<body>`). When nothing is focused the press behaves natively. @default true
   */
  onlyWhenFocused?: boolean;
}

const isBodyLike = (el: Element | null): boolean =>
  !el || el === el.ownerDocument.body || el === el.ownerDocument.documentElement;

/**
 * Makes pressing non-text controls inside `element` not steal focus from the currently focused
 * element (for example toolbar buttons keeping a rich text editor focused). `pointerdown` and
 * `mousedown` default actions are prevented; `click` is unaffected and still fires.
 *
 * Text inputs, textareas, selects, `contenteditable` hosts and anything matched by
 * `options.ignore` keep the native behavior.
 *
 * @param element Container (or single control) whose presses should keep focus.
 * @returns A function removing the listeners (also called on owner cleanup).
 *
 * @example
 * ```ts
 * const clear = makePressKeepsFocus(toolbarEl);
 * ```
 */
export function makePressKeepsFocus(
  element: HTMLElement,
  options: PressKeepsFocusOptions = {},
): VoidFunction {
  if (isServer) return () => {};
  return tryOnCleanup(attachPressKeepsFocus(element, options));
}

/**
 * Adds the listeners without registering any owner cleanup, so it is safe to call from a ref
 * callback (where `onCleanup` is forbidden in Solid 2). Returns the function removing them.
 */
function attachPressKeepsFocus(
  element: HTMLElement,
  options: PressKeepsFocusOptions,
): VoidFunction {
  const handler = (event: Event): void => {
    if (event.defaultPrevented) return;
    if (access(options.enabled) === false) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (isTextEntry(target)) return;
    if (options.ignore?.(target)) return;
    if ((options.onlyWhenFocused ?? true) && isBodyLike(element.ownerDocument.activeElement)) {
      return;
    }
    event.preventDefault();
  };

  element.addEventListener("pointerdown", handler);
  element.addEventListener("mousedown", handler);
  return () => {
    element.removeEventListener("pointerdown", handler);
    element.removeEventListener("mousedown", handler);
  };
}

/**
 * Ref callback factory version of {@link makePressKeepsFocus}. Create it in the component body
 * (so the listeners are cleaned up with the owner) and pass it to `ref`. Works with several
 * elements: each one gets its own listeners. Listeners are only removed when that owner is
 * disposed, so for an element that can unmount and remount (inside `<Show>` or `<For>`), create
 * the factory inside that branch, e.g. inline as `ref={createPressKeepsFocus()}`.
 *
 * @example
 * ```tsx
 * <div role="toolbar" ref={createPressKeepsFocus()}>
 *   <button onClick={bold}>B</button>
 * </div>
 * ```
 */
export function createPressKeepsFocus(
  options: PressKeepsFocusOptions = {},
): (element: HTMLElement) => void {
  if (isServer) return () => {};

  const clears = new Map<HTMLElement, VoidFunction>();
  onCleanup(() => {
    clears.forEach(clear => clear());
    clears.clear();
  });

  // The ref callback runs where `onCleanup` is forbidden, so it only attaches; the cleanup
  // registered above (in the factory's owner) removes every listener it added. Solid doesn't
  // tell a ref when its element unmounts, so listeners stay until that owner is disposed.
  return (element: HTMLElement): void => {
    if (!clears.has(element)) clears.set(element, attachPressKeepsFocus(element, options));
  };
}
