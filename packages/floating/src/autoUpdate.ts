import { getContextElement, getOverflowAncestors } from "./dom.ts";
import type { ReferenceElement } from "./types.ts";

export type AutoUpdateOptions = {
  /** Update when an overflow ancestor, the window or the visual viewport scrolls. Default `true`. */
  ancestorScroll?: boolean;
  /** Update when the window or the visual viewport resizes. Default `true`. */
  ancestorResize?: boolean;
  /** Update when the reference or floating element changes size. Default `true`. */
  elementResize?: boolean;
  /** Update when the reference moves on screen (`IntersectionObserver`). Default `true`. */
  layoutShift?: boolean;
  /** Poll every animation frame and update when either box changed. Default `false`. */
  animationFrame?: boolean;
};

const rectKey = (el: { getBoundingClientRect: ReferenceElement["getBoundingClientRect"] }) => {
  const r = el.getBoundingClientRect();
  return `${r.x ?? r.left},${r.y ?? r.top},${r.width},${r.height}`;
};

/**
 * Calls `onMove` when `el` moves within the root, by observing an intersection margin that hugs
 * its current box (https://samthor.au/2021/observing-dom/), as Floating UI's `layoutShift`.
 */
function observeMove(el: Element, onMove: VoidFunction, ancestorResize: boolean): VoidFunction {
  const win = el.ownerDocument.defaultView!;
  const root = el.ownerDocument.documentElement;
  let io: IntersectionObserver | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timeout);
    io?.disconnect();
    io = undefined;
  };
  const refresh = (skip = false, threshold = 1) => {
    stop();
    const key = rectKey(el);
    const { left, top, width, height } = el.getBoundingClientRect();
    if (!skip) onMove();
    if (!width || !height) return;
    const inset = [top, root.clientWidth - left - width, root.clientHeight - top - height, left];
    const options = {
      rootMargin: inset.map(v => `${-Math.floor(v)}px`).join(" "),
      threshold,
    };
    let first = true;
    const handle = ([entry]: IntersectionObserverEntry[]) => {
      const ratio = entry!.intersectionRatio;
      // A stale entry (the element moved again since): its ratio can't be trusted.
      if (key !== rectKey(el)) return refresh();
      if (ratio !== threshold) {
        if (!first) return refresh();
        // Clipped in place (ratio 0): retry slowly to avoid an update loop.
        if (!ratio) timeout = setTimeout(() => refresh(false, 1e-7), 1000);
        else refresh(false, ratio);
      }
      first = false;
    };
    // The document root keeps the margin relative to this frame's viewport.
    io = new win.IntersectionObserver(handle, { ...options, root: root.ownerDocument });
    io.observe(el);
  };
  // The root size changed: re-observe (`ancestorResize` already updates).
  const onResize = () => refresh(ancestorResize);
  win.addEventListener("resize", onResize);
  refresh(true);
  return () => {
    win.removeEventListener("resize", onResize);
    stop();
  };
}

/**
 * Keeps a floating element's position fresh, like Floating UI's `autoUpdate`: calls `update`
 * now, then whenever an overflow ancestor scrolls, the window resizes, either element resizes,
 * the reference moves, and optionally on every animation frame in which a box changed.
 *
 * Returns an idempotent cleanup. A no-op on the server. Matches the `whileElementsMounted`
 * signature, so it can be passed to `createFloating` directly.
 */
export function makeAutoUpdate(
  reference: ReferenceElement,
  floating: HTMLElement,
  update: () => void,
  options: AutoUpdateOptions = {},
): VoidFunction {
  const {
    ancestorScroll = true,
    ancestorResize = true,
    elementResize = true,
    layoutShift = true,
    animationFrame = false,
  } = options;
  const win = floating.ownerDocument?.defaultView;
  if (!win) return () => {};

  const cleanups: VoidFunction[] = [];
  const context = getContextElement(reference);

  const listen = (target: EventTarget | null | undefined, type: string) => {
    if (!target) return;
    target.addEventListener(type, update, { passive: true });
    cleanups.push(() => target.removeEventListener(type, update));
  };
  if (ancestorScroll) {
    const ancestors = [
      ...(context ? getOverflowAncestors(context) : []),
      ...getOverflowAncestors(floating),
    ];
    for (const target of new Set([win, win.visualViewport, ...ancestors])) listen(target, "scroll");
  }
  if (ancestorResize) {
    listen(win, "resize");
    listen(win.visualViewport, "resize");
  }

  if (context && layoutShift && typeof win.IntersectionObserver === "function")
    cleanups.push(observeMove(context, update, ancestorResize));

  if (elementResize && typeof win.ResizeObserver === "function") {
    let frame = 0;
    const observer = new win.ResizeObserver(([entry]) => {
      // The reference resized: pause observing the floating element for a frame, so a `size`
      // callback that resizes it does not loop.
      if (entry?.target === context && win.requestAnimationFrame) {
        observer.unobserve(floating);
        win.cancelAnimationFrame(frame);
        frame = win.requestAnimationFrame(() => observer.observe(floating));
      }
      update();
    });
    if (context && !animationFrame) observer.observe(context);
    observer.observe(floating);
    cleanups.push(() => {
      observer.disconnect();
      if (frame) win.cancelAnimationFrame(frame);
    });
  }

  if (animationFrame && typeof win.requestAnimationFrame === "function") {
    const key = () => rectKey(reference) + rectKey(floating);
    let previous = key();
    let frame = win.requestAnimationFrame(function tick() {
      if (previous !== (previous = key())) update();
      frame = win.requestAnimationFrame(tick);
    });
    cleanups.push(() => win.cancelAnimationFrame(frame));
  }

  update();

  return () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
}

/** Alias of `makeAutoUpdate`, named as in other positioning libraries. */
export const autoUpdate: typeof makeAutoUpdate = makeAutoUpdate;
