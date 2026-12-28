import { isServer } from "@solidjs/web";
import { keys } from "@solid-primitives/utils";
import { type Component, createMemo, createRenderEffect } from "solid-js";

export type WindowEventProps = {
  [K in keyof WindowEventMap as `on${Capitalize<K>}` | `on${K}`]?: (
    event: WindowEventMap[K],
  ) => void;
};
export type DocumentEventProps = {
  [K in keyof DocumentEventMap as `on${Capitalize<K>}` | `on${K}`]?: (
    event: DocumentEventMap[K],
  ) => void;
};

const attachPropListeners = (
  target: typeof window | typeof document,
  props: WindowEventProps | DocumentEventProps,
) => {
  keys(props).forEach(attr => {
    if (!attr.startsWith("on")) return;
    const type = attr.substring(2).toLowerCase();
    // Client-only (the components return early on the server): neither takes a hydration id (#1181).
    // The memo keeps the listener in place while the prop gives the same function.
    const listener = createMemo(() => props[attr] as EventListener | undefined, {
      transparent: true,
    });
    // a render effect, so a listener is in place during setup
    createRenderEffect(
      listener,
      handler => {
        if (typeof handler !== "function") return;
        target.addEventListener(type, handler);
        return () => target.removeEventListener(type, handler);
      },
      { transparent: true },
    );
  });
};

/**
 * Listen to the `window` DOM Events, using a component.
 *
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/event-listener#WindowEventListener
 *
 * @example
 * <WindowEventListener onMouseMove={e => console.log(e.x, e.y)} />
 */
export const WindowEventListener: Component<WindowEventProps> = props => {
  if (isServer) return null;
  attachPropListeners(window, props);
};

/**
 * Listen to the `document` DOM Events, using a component.
 *
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/event-listener#DocumentEventListener
 *
 * @example
 * <DocumentEventListener onMouseMove={e => console.log(e.x, e.y)} />
 */
export const DocumentEventListener: Component<DocumentEventProps> = props => {
  if (isServer) return null;
  attachPropListeners(document, props);
};
