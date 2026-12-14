import { createHydratableSingletonRoot } from "@solid-primitives/rootless";
import { createDerivedStaticStore, createStaticStore } from "@solid-primitives/static-store";
import {
  afterHydration,
  asAccessor,
  onClientSettled,
  type MaybeAccessor,
  type Position,
} from "@solid-primitives/utils";
import { type Accessor, createEffect, createSignal } from "solid-js";
import { sharedConfig } from "solid-js/internal";
import { isServer } from "@solidjs/web";
import {
  DEFAULT_MOUSE_POSITION,
  DEFAULT_RELATIVE_ELEMENT_POSITION,
  getPositionToElement,
  makeMouseInsideListener,
  makeMousePositionListener,
} from "./common.ts";
import type {
  FollowTouchOptions,
  MousePositionInside,
  PositionRelativeToElement,
  UseTouchOptions,
} from "./types.ts";

export interface MousePositionOptions extends UseTouchOptions, FollowTouchOptions {
  /**
   * Initial values
   * @default { x: 0, y: 0, isInside: false, sourceType: null }
   */
  initialValue?: Partial<MousePositionInside>;
}

export interface PositionToElementOptions extends UseTouchOptions, FollowTouchOptions {
  /**
   * Initial value
   * @default { x: 0, y: 0, top: 0, left: 0, width: 0, height: 0, isInside: false }
   */
  initialValue?: Partial<PositionRelativeToElement>;
}

/**
 * Attaches event listeners to {@link target} element to provide a reactive object of current mouse position on the page.
 * @param target (Defaults to `window`) element to attach the listeners to – can be a reactive function
 * @param options {@link MousePositionOptions}
 * @returns reactive object of current mouse position on the page
 * ```ts
 * { x: number, y: number, sourceType: MouseSourceType, isInside: boolean }
 * ```
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/mouse#createmouseposition
 * @example
 * const [el, setEl] = createSignal(ref)
 * const pos = createMousePosition(el, { touch: false })
 * createEffect(
 *   () => [pos.x, pos.y],
 *   ([x, y]) => console.log(x, y),
 * );
 */
export function createMousePosition(
  target?: MaybeAccessor<SVGSVGElement | HTMLElement | Window | Document>,
  options: MousePositionOptions = {},
): MousePositionInside {
  const fallback: MousePositionInside = {
    ...DEFAULT_MOUSE_POSITION,
    ...options.initialValue,
  };

  if (isServer) {
    return fallback;
  }

  const [state, setState] = createStaticStore(fallback);

  const attachListeners = (
    el: SVGSVGElement | HTMLElement | Window | Document | undefined,
  ): VoidFunction => {
    const clear1 = makeMousePositionListener(el, setState, options);
    const clear2 = makeMouseInsideListener(el, setState.bind(void 0, "isInside"), options);
    return () => {
      clear1();
      clear2();
    };
  };

  if (typeof target !== "function") attachListeners(target);
  else
    createEffect(
      () => target(),
      el => attachListeners(el),
      // Client-only (the server returns above): take no hydration id, or later siblings'
      // ids shift (#1181).
      { transparent: true },
    );

  return state;
}

/**
 * Attaches event listeners to `window` to provide a reactive object of current mouse position on the page.
 *
 * This is a [singleton root primitive](https://github.com/solidjs-community/solid-primitives/tree/main/packages/rootless#createSingletonRoot).
 * @returns reactive object of current mouse position on the page
 * ```ts
 * { x: number, y: number, sourceType: MouseSourceType, isInside: boolean }
 * ```
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/mouse#useMousePosition
 * @example
 * const pos = useMousePosition()
 * createEffect(
 *   () => [pos.x, pos.y],
 *   ([x, y]) => console.log(x, y),
 * );
 */
export const useMousePosition: ReturnType<typeof createHydratableSingletonRoot> =
  /*#__PURE__*/ createHydratableSingletonRoot(createMousePosition.bind(void 0, void 0, void 0));

/**
 * Provides an autoupdating position relative to an element based on provided page position.
 *
 * @param element target `Element` used in calculations
 * @param pos reactive function returning page position *(relative to the page not window)*
 * @param options {@link PositionToElementOptions}
 * @returns Autoupdating position relative to top-left of the target + current bounds of the element.
 *
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/mouse#createPositionToElement
 *
 * @example
 * const [el, setEl] = createSignal(ref)
 * const pos = useMousePosition()
 * const relative = createPositionToElement(el, () => pos)
 * createEffect(
 *   () => [relative.x, relative.y],
 *   ([x, y]) => console.log(x, y),
 * );
 */
export function createPositionToElement(
  element: Element | Accessor<Element | undefined>,
  pos: Accessor<Position>,
  options: PositionToElementOptions = {},
): PositionRelativeToElement {
  const fallback: PositionRelativeToElement = {
    ...DEFAULT_RELATIVE_ELEMENT_POSITION,
    ...options.initialValue,
  };

  if (isServer) {
    // Same derived-store memo as the client, so later siblings keep their hydration ids.
    return createDerivedStaticStore(() => fallback);
  }

  const isFn = typeof element === "function",
    isHydrating = sharedConfig.hydrating,
    getEl = asAccessor(element),
    [shouldFallback, setShouldFallback] = createSignal(!!isHydrating, { equals: false });

  // During hydration, measure in the frame after hydration: onSettled would measure inside
  // hydrate() (forcing a layout flush), and its owner would shift later siblings' hydration ids.
  if (isHydrating) afterHydration(() => setShouldFallback(false));
  // In a client-only render, a ref target isn't populated until mount. onClientSettled, not
  // onSettled: this path runs on the client only, so it must not take a hydration id (#1181).
  else if (isFn)
    onClientSettled(() => {
      setShouldFallback(false);
    });

  return createDerivedStaticStore(() => {
    let el!: Element | undefined;
    if (shouldFallback() || !(el = getEl())) return fallback;
    const { x, y } = pos();
    return getPositionToElement(x, y, el);
  });
}
