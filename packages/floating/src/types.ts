export type Side = "top" | "right" | "bottom" | "left";
export type Alignment = "start" | "end";
export type Placement = Side | `${Side}-${Alignment}`;
export type Strategy = "absolute" | "fixed";

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Rect = Point & Size;
export type Sides = Record<Side, number>;
/** A single number applies to all four sides. */
export type Padding = number | Partial<Sides>;

/** Anything with a bounding box: a DOM element, or a virtual anchor such as the cursor. */
export type VirtualElement = {
  getBoundingClientRect(): {
    x?: number;
    y?: number;
    left?: number;
    top?: number;
    width: number;
    height: number;
  };
  /** Scroll and clipping ancestors are looked up from this element. */
  contextElement?: Element;
};
export type ReferenceElement = Element | VirtualElement;

/**
 * `mainAxis` moves away from the reference, `crossAxis` along it. `alignmentAxis` replaces
 * `crossAxis` on `-start` / `-end` placements and is inverted for `-end`.
 */
export type OffsetOptions =
  number | { mainAxis?: number; crossAxis?: number; alignmentAxis?: number | null };

export type FlipOptions = {
  /** Default: the opposite side; for aligned placements the opposite alignment first. */
  fallbackPlacements?: readonly Placement[];
  /** Also count overflow on the alignment sides. Default `true`. */
  crossAxis?: boolean;
  /** Try the opposite alignment (`bottom-end` → `bottom-start`). Default `true`. */
  flipAlignment?: boolean;
  /** When nothing fits: the least overflowing candidate, or the initial placement. Default `"bestFit"`. */
  fallbackStrategy?: "bestFit" | "initialPlacement";
  padding?: Padding;
};

export type ShiftOptions = {
  /** Shift along the reference edge (x for top/bottom). Default `true`. */
  mainAxis?: boolean;
  /** Shift on the placement axis, overlapping the reference. Default `false`. */
  crossAxis?: boolean;
  /**
   * Stop shifting once the element would detach from the reference. `offset` is how far it
   * stays attached (a number applies to `mainAxis`).
   */
  limit?: boolean | { offset?: number | { mainAxis?: number; crossAxis?: number } };
  padding?: Padding;
};

export type SizeApplyArgs = {
  availableWidth: number;
  availableHeight: number;
  transformOrigin: string;
  placement: Placement;
  elements: { reference: ReferenceElement; floating: HTMLElement };
};

export type SizeOptions = {
  padding?: Padding;
  /** Called with the result; if it resizes the floating element, the position is solved again. */
  apply?: (args: SizeApplyArgs) => void;
};

export type HideOptions = { padding?: Padding };

export type ArrowOptions = {
  element: Element | null | undefined;
  /** Minimum distance between the arrow and the floating element's edges. Default `0`. */
  padding?: Padding;
};

export type Boundary = Element | readonly Element[] | Rect;
export type RootBoundary = "viewport" | "document" | Rect;

export type PositionOptions = {
  /** Default `"bottom"`. */
  placement?: Placement;
  /** Default `"absolute"`. */
  strategy?: Strategy;
  /** Flips what `-start` / `-end` mean on top and bottom placements. */
  rtl?: boolean;
  offset?: OffsetOptions;
  flip?: boolean | FlipOptions;
  shift?: boolean | ShiftOptions;
  size?: SizeOptions;
  /** Report `middlewareData.hide`. */
  hide?: boolean | HideOptions;
  /** Default: the clipping (overflow) ancestors. Elements, or a rect in viewport coordinates. */
  boundary?: Boundary;
  /** Default `"viewport"`, using `visualViewport` when available. */
  rootBoundary?: RootBoundary;
};

export type ComputePositionOptions = PositionOptions & { arrow?: ArrowOptions };

export type ArrowData = {
  /** Set for top/bottom placements. */
  x?: number;
  /** Set for left/right placements. */
  y?: number;
  /** How far the arrow is from pointing at the reference center. */
  centerOffset: number;
  /** How far the floating element was moved so the arrow still points at a small reference. */
  alignmentOffset?: number;
};

export type MiddlewareData = {
  arrow?: ArrowData;
  hide?: {
    /** The reference is fully clipped by its clipping ancestors. */
    referenceHidden: boolean;
    /** The floating element is fully outside the reference's clipping ancestors. */
    escaped: boolean;
  };
  /** The final placement differs from the requested one. */
  flipped: boolean;
  /** The floating element was moved by `shift`. */
  shifted: boolean;
  shift: Point;
  /** Room for the floating element inside the boundary, in px. Can be negative. */
  availableWidth: number;
  availableHeight: number;
  /** Origin pointing at the reference (or arrow) center, e.g. `"24px 0px"`. */
  transformOrigin: string;
};

export type ComputePositionResult = {
  x: number;
  y: number;
  placement: Placement;
  strategy: Strategy;
  middlewareData: MiddlewareData;
};
