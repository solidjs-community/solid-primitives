import { type Accessor, createEffect, createSignal } from "solid-js";
import { isServer } from "@solidjs/web";
import { access, noop, type FalsyValue, type MaybeAccessor } from "@solid-primitives/utils";
import { type CursorProperty } from "./types.ts";

export type { CursorProperty };

/**
 * Set selected {@link cursor} to body element styles immediately.
 *
 * Returns a cleanup function that restores the previous cursor.
 *
 * @param cursor Cursor css property. E.g. "pointer", "grab", "zoom-in", "wait", etc.
 *
 * @example
 * ```ts
 * const restore = makeBodyCursor("wait");
 * // ... async operation ...
 * restore();
 * ```
 */
export function makeBodyCursor(cursor: CursorProperty): VoidFunction {
  if (isServer) return noop;
  return makeElementCursor(document.body, cursor);
}

/**
 * Set selected {@link cursor} to {@link target} element styles immediately.
 *
 * Returns a cleanup function that restores the previous cursor.
 *
 * @param target HTMLElement to set the cursor on.
 * @param cursor Cursor css property. E.g. "pointer", "grab", "zoom-in", "wait", etc.
 *
 * @example
 * ```ts
 * const restore = makeElementCursor(el, "wait");
 * // ... async operation ...
 * restore();
 * ```
 */
export function makeElementCursor(target: HTMLElement, cursor: CursorProperty): VoidFunction {
  if (isServer) return noop;
  const prevValue = target.style.getPropertyValue("cursor");
  const prevPriority = target.style.getPropertyPriority("cursor");
  target.style.setProperty("cursor", cursor, "important");
  return () => {
    prevValue
      ? target.style.setProperty("cursor", prevValue, prevPriority)
      : target.style.removeProperty("cursor");
  };
}

/**
 * Set selected {@link cursor} to {@link target} styles reactively.
 *
 * @param target HTMLElement or a reactive signal returning one. Returning falsy value will unset the cursor.
 * @param cursor Cursor css property. E.g. "pointer", "grab", "zoom-in", "wait", etc.
 *
 * @example
 * ```ts
 * const target = document.querySelector("#element");
 * const [cursor, setCursor] = createSignal("pointer");
 * const [enabled, setEnabled] = createSignal(true);
 *
 * createElementCursor(() => enabled() && target, cursor);
 *
 * setCursor("help");
 * ```
 */
export function createElementCursor(
  target: Accessor<HTMLElement | FalsyValue> | HTMLElement,
  cursor: MaybeAccessor<CursorProperty>,
): void {
  if (isServer) return;

  type State = { el: HTMLElement | FalsyValue; cursorValue: CursorProperty };

  const compute = (): State => ({
    el: access(target),
    cursorValue: access(cursor),
  });

  const apply = ({ el, cursorValue }: State) => {
    if (!el) return;
    const prevValue = el.style.getPropertyValue("cursor");
    const prevPriority = el.style.getPropertyPriority("cursor");
    el.style.setProperty("cursor", cursorValue, "important");
    return () => {
      prevValue
        ? el.style.setProperty("cursor", prevValue, prevPriority)
        : el.style.removeProperty("cursor");
    };
  };

  // Client-only: the server creates no nodes, so this effect must take no hydration id (#1181).
  createEffect(compute, apply, { transparent: true });
}

/**
 * Set selected {@link cursor} to body element styles reactively.
 *
 * @param cursor Signal returing a cursor css property. E.g. "pointer", "grab", "zoom-in", "wait", etc. Returning falsy value will unset the cursor.
 *
 * @example
 * ```ts
 * const [cursor, setCursor] = createSignal("pointer");
 * const [enabled, setEnabled] = createSignal(true);
 *
 * createBodyCursor(() => enabled() && cursor());
 *
 * setCursor("help");
 * ```
 */
export function createBodyCursor(cursor: Accessor<CursorProperty | FalsyValue>): void {
  if (isServer) return;

  createEffect(
    cursor,
    cursorValue => {
      if (!cursorValue) return;
      const prevValue = document.body.style.getPropertyValue("cursor");
      const prevPriority = document.body.style.getPropertyPriority("cursor");
      document.body.style.setProperty("cursor", cursorValue, "important");
      return () => {
        prevValue
          ? document.body.style.setProperty("cursor", prevValue, prevPriority)
          : document.body.style.removeProperty("cursor");
      };
    },
    // Client-only: the server creates no nodes, so this effect must take no hydration id (#1181).
    { transparent: true },
  );
}

/**
 * Reactively sets "grab" cursor on {@link target} and switches to "grabbing" on the body during drag.
 *
 * Setting "grabbing" on the body ensures the cursor renders correctly everywhere during drag,
 * not just over the target element.
 *
 * @param target HTMLElement or a reactive signal returning one. Returning falsy value will disable the cursor.
 * @param options Optional overrides for the grab and grabbing cursor values.
 *
 * @example
 * ```ts
 * const [ref, setRef] = createSignal<HTMLElement>();
 *
 * createDragCursor(ref);
 *
 * <div ref={setRef}>Drag me</div>
 * ```
 */
export function createDragCursor(
  target: Accessor<HTMLElement | FalsyValue> | HTMLElement,
  options?: { grab?: CursorProperty; grabbing?: CursorProperty },
): void {
  if (isServer) return;

  const grab = options?.grab ?? "grab";
  const grabbing = options?.grabbing ?? "grabbing";
  const [dragging, setDragging] = createSignal(false);

  // Both create only transparent client nodes, so they are safe after the guard.
  // During drag, "grabbing" is set on body so it shows globally.
  // "grab" is cleared from the element so the body cursor can inherit through —
  // element inline styles (even without !important) would otherwise win over body.
  createBodyCursor(() => dragging() && grabbing);
  createElementCursor(() => {
    const el = access(target);
    return dragging() ? false : el;
  }, grab);

  createEffect(
    () => access(target),
    el => {
      if (!el) {
        setDragging(false);
        return;
      }
      const onDown = () => setDragging(true);
      const onUp = () => setDragging(false);
      el.addEventListener("pointerdown", onDown);
      document.addEventListener("pointerup", onUp);
      document.addEventListener("pointercancel", onUp);
      return () => {
        el.removeEventListener("pointerdown", onDown);
        document.removeEventListener("pointerup", onUp);
        document.removeEventListener("pointercancel", onUp);
      };
    },
    // Client-only: the server creates no nodes, so this effect must take no hydration id (#1181).
    { transparent: true },
  );
}

/**
 * Returns a ref callback that sets a cursor on the element(s) it is attached to.
 *
 * Accepts a static cursor value or a reactive signal. Call it in the component body: the
 * cursor is restored when the element unmounts or the component is disposed. One returned
 * callback can be attached to several elements.
 *
 * @example
 * ```tsx
 * // static
 * <div ref={cursorRef("pointer")}>...</div>
 *
 * // reactive
 * const [cursor, setCursor] = createSignal<CursorProperty>("pointer");
 * <div ref={cursorRef(cursor)}>...</div>
 * ```
 */
export function cursorRef(
  cursor: MaybeAccessor<CursorProperty>,
): (el: HTMLElement) => VoidFunction {
  // The server creates no nodes; the client's effect is transparent, so neither side takes a
  // hydration id (#1181).
  if (isServer) return () => noop;

  // The ref callback can't create primitives, so the effect lives here and the callback only edits this list.
  const [els, setEls] = createSignal<HTMLElement[]>([], { ownedWrite: true });

  createEffect(
    () => ({ list: els(), cursorValue: access(cursor) }),
    ({ list, cursorValue }) => {
      const restores = list.map(el => makeElementCursor(el, cursorValue));
      return () => restores.reverse().forEach(restore => restore());
    },
    { transparent: true },
  );

  return el => {
    setEls(list => [...list, el]);
    // The runtime ignores this return value; the owner disposal above restores the cursor.
    return () => setEls(list => list.filter(item => item !== el));
  };
}
