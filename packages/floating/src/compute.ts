import type {
  Alignment,
  ArrowData,
  ComputePositionResult,
  MiddlewareData,
  Padding,
  Placement,
  Point,
  PositionOptions,
  Rect,
  Side,
  Sides,
  Size,
} from "./types.ts";

type Axis = "x" | "y";

const OPPOSITE: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };
const LENGTH = { x: "width", y: "height" } as const;
const START = { x: "left", y: "top" } as const;
const END = { x: "right", y: "bottom" } as const;

export const getSide = (placement: Placement): Side => placement.split("-")[0] as Side;
const getAlignment = (placement: Placement): Alignment | undefined =>
  placement.split("-")[1] as Alignment | undefined;
/** Axis the placement side sits on: `y` for top/bottom. */
const getSideAxis = (placement: Placement): Axis => (/^[tb]/.test(placement) ? "y" : "x");

/** Swaps the side, keeps the alignment: `top-start` -> `bottom-start`. */
export const getOppositePlacement = (placement: Placement): Placement =>
  placement.replace(/^\w+/, side => OPPOSITE[side as Side]) as Placement;
const getOppositeAlignment = (placement: Placement): Placement =>
  placement.replace(/start|end/, a => (a === "start" ? "end" : "start")) as Placement;

const clamp = (min: number, value: number, max: number): number =>
  Math.max(min, Math.min(value, max));

export const toSides = (padding: Padding = 0): Sides =>
  typeof padding === "number"
    ? { top: padding, right: padding, bottom: padding, left: padding }
    : {
        top: padding.top ?? 0,
        right: padding.right ?? 0,
        bottom: padding.bottom ?? 0,
        left: padding.left ?? 0,
      };

/** How far `rect` sticks out past each edge of `clip`: positive is overflowing. */
const getOverflow = (rect: Rect, clip: Rect, padding?: Padding): Sides => {
  const p = toSides(padding);
  return {
    top: clip.y - rect.y + p.top,
    bottom: rect.y + rect.height - clip.y - clip.height + p.bottom,
    left: clip.x - rect.x + p.left,
    right: rect.x + rect.width - clip.x - clip.width + p.right,
  };
};

/** Fully outside `clip` on at least one side. */
const isClipped = (rect: Rect, clip: Rect, padding?: Padding): boolean => {
  const o = getOverflow(rect, clip, padding);
  return (
    o.top >= rect.height || o.bottom >= rect.height || o.left >= rect.width || o.right >= rect.width
  );
};

const optionsOf = <T extends object>(value: boolean | T | undefined): T | undefined =>
  value === true ? ({} as T) : value || undefined;

export type SolveExtras = {
  /** Viewport coordinates of the origin that `x`/`y` are measured from. Default `{0, 0}`. */
  origin?: Point;
  /** Viewport px per local CSS px of that coordinate space; px results are divided by it. */
  scale?: Point;
  /**
   * Arrow size and padding; enables `middlewareData.arrow`. `parent` is the inner size of the
   * arrow's offset parent, default the floating size.
   */
  arrow?: Size & { padding?: Padding; parent?: Size };
  /** Clipping rect of the reference, for `hide`. Default `clipping`. */
  referenceClipping?: Rect;
};

/**
 * Pure geometry: all rects share one coordinate space (the viewport when called through
 * `computePosition`). Same semantics as Floating UI's `offset`, `flip`, `shift` (+ `limitShift`),
 * `size`, `hide` and `arrow` middleware, run in that order.
 *
 * @param reference reference rect
 * @param floating floating element size
 * @param clipping rect the floating element should stay within
 */
export function computePositionFromRects(
  reference: Rect,
  floating: Size,
  clipping: Rect,
  options: PositionOptions = {},
  extras: SolveExtras = {},
): ComputePositionResult {
  const { placement: initialPlacement = "bottom", strategy = "absolute", rtl = false } = options;
  const { origin = { x: 0, y: 0 }, scale = { x: 1, y: 1 }, arrow } = extras;
  const flip = optionsOf(options.flip);
  const shift = optionsOf(options.shift);
  const hide = optionsOf(options.hide);

  const overflowAt = (c: Point, padding?: Padding) =>
    getOverflow({ ...c, ...floating }, clipping, padding);

  const offset = options.offset ?? 0;
  const {
    mainAxis: gap = 0,
    crossAxis: skid = 0,
    alignmentAxis,
  } = typeof offset === "number" ? { mainAxis: offset } : offset;

  /** Coordinates for a placement, offset included. */
  const place = (placement: Placement): Point => {
    const sideAxis = getSideAxis(placement);
    const axis = sideAxis === "y" ? "x" : "y";
    const alignment = getAlignment(placement);
    const dir = rtl && axis === "x" ? -1 : 1;
    const align = alignment === "end" ? dir : alignment ? -dir : 0;
    const before = getSide(placement) === START[sideAxis];
    const sideLen = LENGTH[sideAxis];
    return {
      [sideAxis]: before
        ? reference[sideAxis] - floating[sideLen] - gap
        : reference[sideAxis] + reference[sideLen] + gap,
      [axis]:
        reference[axis] +
        ((reference[LENGTH[axis]] - floating[LENGTH[axis]]) / 2) * (1 + align) +
        (alignment && typeof alignmentAxis === "number" ? -align * dir * alignmentAxis : skid) *
          dir,
    } as Point;
  };

  /** Edge an aligned element grows towards (or the start edge, when centered). */
  const startEdge = (alignment: Alignment | undefined, axis: Axis): Side =>
    alignment === (rtl && axis === "x" ? "end" : "start") ? END[axis] : START[axis];

  let placement = initialPlacement;
  if (flip) {
    const { crossAxis = true, flipAlignment = true, fallbackStrategy = "bestFit" } = flip;
    const opposite = getOppositePlacement(initialPlacement);
    const candidates = [
      initialPlacement,
      ...(flip.fallbackPlacements ??
        (getAlignment(initialPlacement) && flipAlignment
          ? [getOppositeAlignment(initialPlacement), opposite, getOppositeAlignment(opposite)]
          : [opposite])),
    ];
    const tried: { placement: Placement; overflows: number[] }[] = [];
    let fits = false;
    for (const candidate of candidates) {
      const o = overflowAt(place(candidate), flip.padding);
      const overflows = [o[getSide(candidate)]];
      if (crossAxis) {
        const axis = getSideAxis(candidate) === "y" ? "x" : "y";
        let side = startEdge(getAlignment(candidate), axis);
        if (reference[LENGTH[axis]] > floating[LENGTH[axis]]) side = OPPOSITE[side];
        overflows.push(o[side], o[OPPOSITE[side]]);
      }
      tried.push({ placement: candidate, overflows });
      if ((fits = overflows.every(v => v <= 0))) {
        placement = candidate;
        break;
      }
    }
    if (!fits) {
      // Fits the placement side: least overflow on the main alignment side. Otherwise the
      // smallest total overflow (stable sorts keep candidate order on ties).
      placement =
        tried.filter(d => d.overflows[0]! <= 0).sort((a, b) => a.overflows[1]! - b.overflows[1]!)[0]
          ?.placement ??
        (fallbackStrategy === "bestFit"
          ? tried
              .map(d => ({ ...d, total: d.overflows.reduce((s, v) => s + Math.max(0, v), 0) }))
              .sort((a, b) => a.total - b.total)[0]!.placement
          : initialPlacement);
    }
  }

  const side = getSide(placement);
  const alignment = getAlignment(placement);
  const sideAxis = getSideAxis(placement);
  const alignAxis: Axis = sideAxis === "y" ? "x" : "y";
  let coords = place(placement);

  let shiftData: Point = { x: 0, y: 0 };
  const runShift = () => {
    if (!shift) return;
    const { mainAxis = true, crossAxis = false, limit } = shift;
    const o = overflowAt(coords, shift.padding);
    const next = { ...coords };
    const shiftAxis = (axis: Axis) =>
      (next[axis] = clamp(
        coords[axis] + o[START[axis]],
        coords[axis],
        coords[axis] - o[END[axis]],
      ));
    if (mainAxis) shiftAxis(alignAxis);
    if (crossAxis) shiftAxis(sideAxis);
    if (limit) {
      const raw = limit === true ? 0 : (limit.offset ?? 0);
      const offset = typeof raw === "number" ? { mainAxis: raw } : raw;
      const limitTo = (axis: Axis, min: number, max: number) =>
        (next[axis] = next[axis] < min ? min : next[axis] > max ? max : next[axis]);
      const alignLen = LENGTH[alignAxis];
      const mainOffset = offset.mainAxis ?? 0;
      limitTo(
        alignAxis,
        reference[alignAxis] - floating[alignLen] + mainOffset,
        reference[alignAxis] + reference[alignLen] - mainOffset,
      );
      // On the placement axis the offset gap to the reference is kept.
      const sideLen = LENGTH[sideAxis];
      const crossOffset = offset.crossAxis ?? 0;
      const originSide = side === "top" || side === "left";
      limitTo(
        sideAxis,
        reference[sideAxis] - floating[sideLen] + (originSide ? -gap : crossOffset),
        reference[sideAxis] + reference[sideLen] - (originSide ? crossOffset : -gap),
      );
    }
    shiftData = { x: next.x - coords.x, y: next.y - coords.y };
    coords = next;
  };
  runShift();

  // Arrow: may move the floating element once so the arrow still points at a small reference
  // on an aligned placement, then shift runs again (as Floating UI's middleware reset does).
  let arrowData: ArrowData | undefined;
  const runArrow = (first: boolean): boolean => {
    const len = LENGTH[alignAxis];
    const padding = toSides(arrow!.padding);
    const arrowLen = arrow![len];
    const clientSize = arrow!.parent?.[len] || floating[len];
    const largestPadding = clientSize / 2 - arrowLen / 2 - 1;
    const minPadding = Math.min(padding[START[alignAxis]], largestPadding);
    const maxPadding = Math.min(padding[END[alignAxis]], largestPadding);
    const max = clientSize - arrowLen - maxPadding;
    const center =
      clientSize / 2 -
      arrowLen / 2 +
      reference[alignAxis] +
      reference[len] / 2 -
      coords[alignAxis] -
      floating[len] / 2;
    const offset = clamp(minPadding, center, max);
    const move =
      first &&
      !!alignment &&
      center !== offset &&
      reference[len] / 2 - (center < minPadding ? minPadding : maxPadding) - arrowLen / 2 < 0;
    const alignmentOffset = move ? center - (center < minPadding ? minPadding : max) : 0;
    coords = { ...coords, [alignAxis]: coords[alignAxis] + alignmentOffset };
    arrowData = {
      ...arrowData,
      [alignAxis]: offset,
      centerOffset: center - offset - alignmentOffset,
      ...(move && { alignmentOffset }),
    };
    return move;
  };
  if (arrow && runArrow(true)) {
    runShift();
    runArrow(false);
  }

  // Available size: up to the edge the element grows towards, the whole boundary on axes
  // `shift` keeps it inside, and symmetric room around a centered element without `shift`.
  const o = overflowAt(coords, options.size?.padding);
  const available = (axis: Axis): number => {
    const len = floating[LENGTH[axis]];
    const [start, end] = [o[START[axis]], o[END[axis]]];
    if (shift ? (axis === alignAxis ? (shift.mainAxis ?? true) : shift.crossAxis) : false)
      return len - start - end;
    if (!shift && !alignment && axis === alignAxis) return len - 2 * Math.max(start, end);
    const edge = axis === sideAxis ? side : alignment ? startEdge(alignment, axis) : END[axis];
    return Math.min(len - o[edge], len - start - end);
  };
  // Transform origin: the arrow, or the reference center clamped to the floating element.
  const len = LENGTH[alignAxis];
  const crossOrigin = arrowData
    ? arrowData[alignAxis]! + arrow![len] / 2
    : clamp(0, reference[alignAxis] + reference[len] / 2 - coords[alignAxis], floating[len]);
  const mainOrigin = side === START[sideAxis] ? floating[LENGTH[sideAxis]] : 0;
  const [ox, oy] = sideAxis === "y" ? [crossOrigin, mainOrigin] : [mainOrigin, crossOrigin];

  const middlewareData: MiddlewareData = {
    flipped: placement !== initialPlacement,
    shifted: !!(shiftData.x || shiftData.y),
    shift: { x: shiftData.x / scale.x, y: shiftData.y / scale.y },
    availableWidth: available("x") / scale.x,
    availableHeight: available("y") / scale.y,
    transformOrigin: `${ox / scale.x}px ${oy / scale.y}px`,
  };
  if (arrowData) {
    const k = scale[alignAxis];
    middlewareData.arrow = {
      [alignAxis]: arrowData[alignAxis]! / k,
      centerOffset: arrowData.centerOffset / k,
    };
    if (arrowData.alignmentOffset)
      middlewareData.arrow.alignmentOffset = arrowData.alignmentOffset / k;
  }
  if (hide) {
    const clip = extras.referenceClipping ?? clipping;
    middlewareData.hide = {
      referenceHidden: isClipped(reference, clip, hide.padding),
      escaped: isClipped({ ...coords, ...floating }, clip, hide.padding),
    };
  }

  return {
    x: (coords.x - origin.x) / scale.x,
    y: (coords.y - origin.y) / scale.y,
    placement,
    strategy,
    middlewareData,
  };
}
