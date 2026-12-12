import { makeEventListener } from "@solid-primitives/event-listener";
import { access, afterHydration, noop, type FalsyValue } from "@solid-primitives/utils";
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onSettled,
} from "solid-js";
import { sharedConfig } from "solid-js/internal";
import { isServer } from "@solidjs/web";

export type Bounds = {
  top: number;
  left: number;
  bottom: number;
  right: number;
  width: number;
  height: number;
};

export type NullableBounds = Record<keyof Bounds, number | null>;

export type UpdateGuard = <Args extends unknown[]>(
  update: (...args: Args) => void,
) => (...args: Args) => void;

export type Options = {
  trackScroll?: boolean | UpdateGuard;
  trackMutation?: boolean | UpdateGuard;
  trackResize?: boolean | UpdateGuard;
};

const NULLED_BOUNDS = {
  top: null,
  left: null,
  bottom: null,
  right: null,
  width: null,
  height: null,
} as const;

/**
 * @returns object of element's boundingClientRect with enumerable properties
 */
export function getElementBounds(element: Element): Bounds;
export function getElementBounds(element: Element | FalsyValue): NullableBounds;
export function getElementBounds(element: Element | FalsyValue): NullableBounds {
  if (isServer || !element) {
    return { ...NULLED_BOUNDS };
  }
  const rect = element.getBoundingClientRect();
  return {
    top: rect.top,
    left: rect.left,
    bottom: rect.bottom,
    right: rect.right,
    width: rect.width,
    height: rect.height,
  };
}

/**
 * Creates a reactive store-like object of current element bounds — position on the screen, and size dimensions. Bounds will be automatically updated on scroll, resize events and updates to the dom.
 *
 * @param target Element for calculating bounds. Can be a reactive signal. Set to falsy value to disable tracking.
 * @param options Choose which events should be tracked *(All are enabled by default)*
 * - `options.trackScroll` — listen to window scroll events
 * - `options.trackMutation` — listen to changes to the dom structure/styles
 * - `options.trackResize` — listen to element's resize events
 * @returns reactive object of {@link target} bounds
 * @example
 * ```ts
 * const target = document.querySelector("#my_elem")!;
 * const bounds = createElementBounds(target);
 *
 * createEffect(
 *   () => [bounds.width, bounds.height, bounds.top, bounds.left, bounds.right, bounds.bottom], // all numbers
 *   ([width, height, top, left, right, bottom]) => console.log(width, height, top, left, right, bottom),
 * );
 * ```
 */

export function createElementBounds(
  target: Accessor<Element | FalsyValue> | Element,
  { trackMutation = true, trackResize = true, trackScroll = true }: Options = {},
): Readonly<NullableBounds> {
  if (isServer) {
    // Create the same hydration-id-consuming nodes as the client (the bounds memo and, for an
    // accessor target, the ResizeObserver ref effect), so later siblings keep their hydration
    // ids. Nothing here touches the DOM.
    createMemo(() => NULLED_BOUNDS);
    if (trackResize && typeof target === "function") createEffect(noop, noop);
    return NULLED_BOUNDS;
  }

  const isFn = typeof target === "function",
    [track, trigger] = createSignal(void 0, { equals: false }) as [() => void, () => void];

  let calc: () => NullableBounds;
  // During hydration, match the server-rendered state and measure in the frame after hydration.
  // onSettled would measure inside hydrate(), forcing a style + layout flush mid-hydration.
  if (sharedConfig.hydrating) {
    calc = () => NULLED_BOUNDS;
    afterHydration(() => {
      calc = () => getElementBounds(access(target));
      trigger();
    });
  }
  // a function target might be a jsx ref, so it may not be reactive — retrigger manually on settle
  else if (isFn) {
    calc = () => getElementBounds(target());
    onSettled(trigger);
  }
  // otherwise the target is static and will never change
  else calc = () => getElementBounds(target);

  const memo = createMemo<NullableBounds>(() => (track(), calc()));
  const bounds = {} as NullableBounds;
  (Object.keys(NULLED_BOUNDS) as (keyof NullableBounds)[]).forEach(key => {
    Object.defineProperty(bounds, key, { get: () => memo()[key], enumerable: true });
  });

  if (trackResize) {
    const ro = new ResizeObserver(
      typeof trackResize === "function" ? trackResize(trigger) : trigger,
    );
    if (isFn) {
      createEffect(
        () => target() || null,
        el => {
          if (el) ro.observe(el);
          return () => {
            if (el) ro.unobserve(el);
          };
        },
      );
    } else {
      ro.observe(target);
    }
    onCleanup(() => ro.disconnect());
  }

  if (trackScroll) {
    const scrollHandler = isFn
      ? (e: Event) => {
          const el = target();
          el && e.target instanceof Node && e.target.contains(el) && trigger();
        }
      : (e: Event) => e.target instanceof Node && e.target.contains(target) && trigger();

    makeEventListener(
      window,
      "scroll",
      typeof trackScroll === "function" ? trackScroll(scrollHandler) : scrollHandler,
      { capture: true },
    );
  }

  if (trackMutation) {
    const mo = new MutationObserver(
      typeof trackMutation === "function" ? trackMutation(trigger) : trigger,
    );
    mo.observe(document.body, {
      attributeFilter: ["style", "class"],
      subtree: true,
      childList: true,
    });
    onCleanup(() => mo.disconnect());
  }

  return bounds;
}
