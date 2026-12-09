import { computePositionFromRects } from "./compute.ts";
import type {
  Boundary,
  ComputePositionOptions,
  ComputePositionResult,
  Point,
  Rect,
  ReferenceElement,
  RootBoundary,
  Size,
  Strategy,
} from "./types.ts";

type Box = { origin: Point; scale: Point };

const ZERO: Point = { x: 0, y: 0 };
const ONE: Point = { x: 1, y: 1 };

const style = (el: Element): CSSStyleDeclaration | undefined => {
  try {
    return el.ownerDocument.defaultView?.getComputedStyle(el);
  } catch {
    return undefined;
  }
};

const toRect = (r: ReturnType<ReferenceElement["getBoundingClientRect"]>): Rect => ({
  x: r.x ?? r.left ?? 0,
  y: r.y ?? r.top ?? 0,
  width: r.width,
  height: r.height,
});

const measure = (el: Element): Size => {
  const { width, height } = el.getBoundingClientRect();
  return { width, height };
};

export const getContextElement = (reference: ReferenceElement): Element | undefined =>
  "nodeType" in reference ? reference : reference.contextElement;

/** Flat-tree parent: follows slots and shadow hosts, not iframes. */
const getParent = (el: Element): Element | null =>
  el.assignedSlot ?? el.parentElement ?? (el.parentNode as ShadowRoot | null)?.host ?? null;

const isOverflowElement = (s: CSSStyleDeclaration | undefined): boolean =>
  !!s &&
  /auto|scroll|overlay|hidden|clip/.test(s.overflow + s.overflowX + s.overflowY) &&
  s.display !== "inline" &&
  s.display !== "contents";

/** Scrolling or clipping ancestors, nearest first, up to and including `body`. */
export function getOverflowAncestors(el: Element): Element[] {
  const { body, documentElement } = el.ownerDocument;
  const result: Element[] = [];
  for (let node = getParent(el); node && node !== documentElement; node = getParent(node)) {
    if (isOverflowElement(style(node))) result.push(node);
    if (node === body) break;
  }
  return result;
}

const isTopLayer = (el: Element): boolean =>
  [":popover-open", ":modal", ":fullscreen"].some(selector => {
    try {
      return el.matches(selector);
    } catch {
      return false;
    }
  });

const isSet = (v: string | undefined) => !!v && v !== "none";
const WILL_CHANGE =
  /^(transform|translate|rotate|scale|perspective|filter|backdrop-filter|contain|offset(-path|-position)?|transform-style)$/;

/**
 * Whether an element is the containing block of `position: fixed` / `absolute` descendants
 * without being positioned. `filter` / `backdrop-filter` (and `will-change` naming them) don't
 * count on the root element. Verified in Chromium; see the README for the full table.
 */
const isContainingBlock = (s: CSSStyleDeclaration, isRoot = false): boolean => {
  if (s.display === "contents") return false;
  const x = s as CSSStyleDeclaration & { offsetPath?: string; contentVisibility?: string };
  return (
    [s.transform, s.translate, s.rotate, s.scale, s.perspective, x.offsetPath].some(isSet) ||
    (!isRoot && (isSet(s.filter) || isSet(s.backdropFilter))) ||
    /auto|hidden/.test(x.contentVisibility || "") ||
    s.transformStyle === "preserve-3d" ||
    /paint|layout|strict|content/.test(s.contain || "") ||
    (s.willChange || "")
      .split(/[\s,]+/)
      .some(t => WILL_CHANGE.test(t) && !(isRoot && /filter/.test(t)))
  );
};

const isPositionedOrContainingBlock = (s: CSSStyleDeclaration, isRoot: boolean): boolean =>
  s.display !== "contents" &&
  ((!!s.position && s.position !== "static") || isContainingBlock(s, isRoot));

/**
 * Ancestors that clip `el`, as Floating UI's `"clippingAncestors"`: overflow ancestors, minus
 * those a fixed or absolute containing-block chain escapes.
 */
function getClippingAncestors(el: Element): Element[] {
  if (isTopLayer(el)) return [];
  const { body, documentElement } = el.ownerDocument;
  const result: Element[] = [];
  let position = style(el)?.position;
  for (
    let node = getParent(el);
    node && node !== body && node !== documentElement;
    node = getParent(node)
  ) {
    const s = style(node);
    if (!s) break;
    const escaped = position === "fixed" || (position === "absolute" && s.position === "static");
    if (escaped && !isContainingBlock(s)) continue;
    position = s.position;
    if (isOverflowElement(s)) result.push(node);
  }
  return result;
}

/**
 * Viewport px per local CSS px, from the bounding box versus `offsetWidth`. A difference of 1px or
 * less is treated as rounding.
 */
function getScale(el: Element, rect: DOMRect): Point {
  const { offsetWidth, offsetHeight } = el as HTMLElement;
  const ratio = (measured: number, css: number) =>
    !css || Math.abs(measured - css) <= 1 ? 1 : measured / css > 0 ? measured / css : 1;
  return { x: ratio(rect.width, offsetWidth), y: ratio(rect.height, offsetHeight) };
}

/** Padding box of an element in viewport coordinates (scrollbars excluded). */
function getInnerRect(el: Element): Rect {
  const rect = el.getBoundingClientRect();
  const scale = getScale(el, rect);
  return {
    x: rect.left + el.clientLeft * scale.x,
    y: rect.top + el.clientTop * scale.y,
    width: el.clientWidth * scale.x,
    height: el.clientHeight * scale.y,
  };
}

function getRootRect(doc: Document, rootBoundary: RootBoundary): Rect {
  if (typeof rootBoundary === "object") return rootBoundary;
  const win = doc.defaultView;
  const el = doc.documentElement;
  if (rootBoundary === "document")
    return {
      x: -(win?.scrollX ?? 0),
      y: -(win?.scrollY ?? 0),
      width: Math.max(el.scrollWidth, el.clientWidth),
      height: Math.max(el.scrollHeight, el.clientHeight),
    };
  const vv = win?.visualViewport;
  // A classic scrollbar sits on the left of an RTL root; skip it (unless pinch zoomed).
  const scrollbar =
    win && (!vv || vv.scale === 1) && el.clientWidth && style(el)?.direction === "rtl"
      ? Math.max(0, win.innerWidth - el.clientWidth)
      : 0;
  return vv
    ? { x: vv.offsetLeft + scrollbar, y: vv.offsetTop, width: vv.width, height: vv.height }
    : {
        x: scrollbar,
        y: 0,
        width: el.clientWidth || win?.innerWidth || 0,
        height: el.clientHeight || win?.innerHeight || 0,
      };
}

/**
 * The rect, in viewport coordinates, that `element` has to stay within: the padding boxes of
 * `boundary` (default its clipping ancestors) intersected with `rootBoundary`.
 */
export function getClippingRect(
  element: Element,
  boundary?: Boundary,
  rootBoundary: RootBoundary = "viewport",
): Rect {
  const rects = (
    boundary === undefined
      ? getClippingAncestors(element)
      : "width" in boundary && !("getBoundingClientRect" in boundary)
        ? [boundary]
        : ([] as (Element | Rect)[]).concat(boundary as Element | Element[])
  ).map(b => ("getBoundingClientRect" in b ? getInnerRect(b) : b));
  return rects.reduce(
    (a, b) => {
      const x = Math.max(a.x, b.x);
      const y = Math.max(a.y, b.y);
      return {
        x,
        y,
        width: Math.min(a.x + a.width, b.x + b.width) - x,
        height: Math.min(a.y + a.height, b.y + b.height) - y,
      };
    },
    getRootRect(element.ownerDocument, rootBoundary),
  );
}

/** Viewport origin and scale of a containing block's padding box, its own scroll included. */
function getBlockBox(block: Element): Box {
  const doc = block.ownerDocument;
  const rect = block.getBoundingClientRect();
  const scale = getScale(block, rect);
  // The root (or quirks-mode body) scroller's offsets are the viewport's, already in `rect`.
  const own = block !== doc.documentElement && block !== doc.scrollingElement;
  return {
    origin: {
      x: rect.left + (block.clientLeft - (own ? block.scrollLeft : 0)) * scale.x,
      y: rect.top + (block.clientTop - (own ? block.scrollTop : 0)) * scale.y,
    },
    scale,
  };
}

/**
 * Viewport origin and scale of the space `x` / `y` are measured in: the containing block of the
 * floating element for `strategy`, or the viewport (`fixed`) / document (`absolute`).
 */
export function getOriginAndScale(floating: HTMLElement, strategy: Strategy): Box {
  const doc = floating.ownerDocument;
  const root = doc.documentElement;
  const win = doc.defaultView;
  const initial: Box =
    strategy === "fixed"
      ? { origin: ZERO, scale: ONE }
      : { origin: { x: -(win?.scrollX ?? 0), y: -(win?.scrollY ?? 0) }, scale: ONE };
  // Top-layer elements ignore every ancestor.
  if (isTopLayer(floating)) return initial;
  const find = (test: (s: CSSStyleDeclaration, isRoot: boolean) => boolean) => {
    for (let el = getParent(floating); el; el = getParent(el)) {
      const s = style(el);
      if (!s) return initial;
      if (test(s, el === root)) return getBlockBox(el);
    }
    return initial;
  };
  if (strategy === "fixed") return find(isContainingBlock);
  // `offsetParent` is retargeted across shadow roots and skips slots: walk the flat tree there.
  let crossesShadow = false;
  for (let n: Element | null = floating; n && !crossesShadow; n = n.parentElement)
    crossesShadow =
      !!n.assignedSlot || (!n.parentElement && !!n.parentNode && n.parentNode !== doc);
  if (crossesShadow) return find(isPositionedOrContainingBlock);
  const parent = floating.offsetParent;
  const staticBody = !!parent && parent === doc.body && style(parent)?.position === "static";
  if (parent && parent !== root && !staticBody) return getBlockBox(parent);
  // No positioned ancestor: the document, unless a static body or the root is a containing block.
  for (const el of staticBody ? [parent!, root] : [root]) {
    const s = style(el);
    if (s && isPositionedOrContainingBlock(s, el === root)) return getBlockBox(el);
  }
  return initial;
}

/**
 * Computes where to place `floating` relative to `reference`. Non-reactive; the caller applies
 * the result. `x` / `y` are relative to the floating element's offset parent for `"absolute"`,
 * and to the viewport for `"fixed"` (or the containing block, when an ancestor is one).
 */
export function computePosition(
  reference: ReferenceElement,
  floating: HTMLElement,
  options: ComputePositionOptions = {},
): ComputePositionResult {
  const { strategy = "absolute", boundary, rootBoundary, arrow } = options;
  const solveOptions = {
    ...options,
    strategy,
    rtl: options.rtl ?? style(floating)?.direction === "rtl",
  };
  const solve = (): ComputePositionResult => {
    const { origin, scale } = getOriginAndScale(floating, strategy);
    const arrowEl = arrow?.element;
    const parent = (arrowEl as HTMLElement | null | undefined)?.offsetParent;
    const clientSize = (prop: "clientWidth" | "clientHeight") =>
      (parent?.[prop] || floating[prop]) * scale[prop === "clientWidth" ? "x" : "y"];
    return computePositionFromRects(
      toRect(reference.getBoundingClientRect()),
      measure(floating),
      getClippingRect(floating, boundary, rootBoundary),
      solveOptions,
      {
        origin,
        scale,
        arrow: arrowEl
          ? {
              ...measure(arrowEl),
              padding: arrow.padding,
              parent: { width: clientSize("clientWidth"), height: clientSize("clientHeight") },
            }
          : undefined,
        referenceClipping: options.hide
          ? getClippingRect(
              getContextElement(reference) ?? floating.ownerDocument.documentElement,
              boundary,
              rootBoundary,
            )
          : undefined,
      },
    );
  };

  let result = solve();
  const apply = options.size?.apply;
  if (apply) {
    const before = measure(floating);
    const { availableWidth, availableHeight, transformOrigin } = result.middlewareData;
    apply({
      availableWidth,
      availableHeight,
      transformOrigin,
      placement: result.placement,
      elements: { reference, floating },
    });
    const after = measure(floating);
    if (after.width !== before.width || after.height !== before.height) result = solve();
  }
  return result;
}
