<p>
  <img width="100%" src="https://assets.solidjs.com/banner?type=Primitives&background=tiles&project=floating" alt="Solid Primitives floating">
</p>

# @solid-primitives/floating

[![size](https://img.shields.io/badge/size-4.71_kB-blue?style=for-the-badge)](https://bundlephobia.com/package/@solid-primitives/floating)
[![version](https://img.shields.io/npm/v/@solid-primitives/floating?style=for-the-badge)](https://www.npmjs.com/package/@solid-primitives/floating)
[![stage](https://img.shields.io/endpoint?style=for-the-badge&url=https%3A%2F%2Fraw.githubusercontent.com%2Fsolidjs-community%2Fsolid-primitives%2Fmain%2Fassets%2Fbadges%2Fstage-0.json)](https://github.com/solidjs-community/solid-primitives#contribution-process)

Positioning for popovers, tooltips, dropdowns and other floating elements: placement, offset, flip, shift, available size, hide and arrows. The geometry matches [Floating UI](https://floating-ui.com)'s `offset`, `flip`, `shift` (with `limitShift`), `size`, `hide` and `arrow` middleware, without depending on it.

- [`computePosition`](#computeposition) - measure two elements and get coordinates back.
- [`computePositionFromRects`](#computepositionfromrects) - the same geometry on plain rects, with no DOM.
- [`makeAutoUpdate`](#makeautoupdate) - call `update` when scrolling, resizing or layout shifts make the position stale.
- [`createFloating`](#createfloating) - reactive positioning with styles, wired to auto-updating.
- [`getSizeCssVars` / `applySizeCssVars`](#size-css-variables) - expose the available space to CSS.

## Installation

```bash
npm install @solid-primitives/floating
# or
yarn add @solid-primitives/floating
# or
pnpm add @solid-primitives/floating
```

## `computePosition`

Computes where `floating` goes relative to `reference`. It measures with `getBoundingClientRect`, applies no styles and keeps no state. `x` / `y` are relative to the floating element's offset parent for `strategy: "absolute"` and to the viewport for `"fixed"` (or to a transformed ancestor that is the containing block, see [Containing blocks](#containing-blocks)). A scaled offset parent or containing block is compensated: px results are converted to its local CSS px.

`flip`, `shift` and `hide` are opt-in. The boundary defaults to the floating element's clipping ancestors (`overflow` other than `visible`, skipping those a `fixed` or `absolute` element escapes), intersected with `rootBoundary`, the viewport by default (`visualViewport` when available).

```ts
// Type
function computePosition(
  reference: Element | VirtualElement,
  floating: HTMLElement,
  options?: {
    placement?: Placement; // "top" | "right" | "bottom" | "left", each with "-start" | "-end". Default "bottom"
    strategy?: "absolute" | "fixed"; // default "absolute"
    rtl?: boolean; // default: the floating element's computed `direction`
    offset?: number | { mainAxis?: number; crossAxis?: number; alignmentAxis?: number | null };
    flip?:
      | boolean
      | {
          fallbackPlacements?: Placement[];
          crossAxis?: boolean; // default true
          flipAlignment?: boolean; // default true
          fallbackStrategy?: "bestFit" | "initialPlacement"; // default "bestFit"
          padding?: Padding;
        };
    shift?:
      | boolean
      | {
          mainAxis?: boolean; // along the reference edge, default true
          crossAxis?: boolean; // on the placement axis, overlapping the reference, default false
          limit?: boolean | { offset?: number | { mainAxis?: number; crossAxis?: number } };
          padding?: Padding;
        };
    size?: { padding?: Padding; apply?: (args: SizeApplyArgs) => void };
    hide?: boolean | { padding?: Padding };
    arrow?: { element: Element | null; padding?: Padding };
    boundary?: Element | Element[] | Rect; // default: the clipping ancestors
    rootBoundary?: "viewport" | "document" | Rect;
  },
): {
  x: number;
  y: number;
  placement: Placement; // the placement used, after flipping
  strategy: Strategy;
  middlewareData: {
    flipped: boolean;
    shifted: boolean;
    shift: { x: number; y: number };
    availableWidth: number;
    availableHeight: number;
    transformOrigin: string;
    arrow?: { x?: number; y?: number; centerOffset: number; alignmentOffset?: number };
    hide?: { referenceHidden: boolean; escaped: boolean };
  };
};

// Example
import { computePosition } from "@solid-primitives/floating";

// Position it before measuring, so the measurement and the applied coordinates share a context
Object.assign(tooltip.style, { position: "absolute", left: "0", top: "0" });
const { x, y, placement } = computePosition(button, tooltip, {
  placement: "top",
  offset: 8,
  flip: true,
  shift: { padding: 8 },
});
Object.assign(tooltip.style, { left: `${x}px`, top: `${y}px` });
```

### Notes

Options follow Floating UI's middleware of the same name, applied in the order offset, flip, shift, size, hide, arrow:

- `offset.mainAxis` moves away from the reference, `crossAxis` along it. `alignmentAxis` replaces `crossAxis` on `-start` / `-end` placements and is inverted for `-end`.
- `flip` tries the requested placement, then `fallbackPlacements`. By default that is the opposite side, and for aligned placements the opposite alignment first (`bottom-end`, `bottom-start`, `top-end`, `top-start`). A candidate fits when neither its side nor (with `crossAxis`) its alignment sides overflow. If none fits, it takes the one that fits on its side with the least alignment overflow, otherwise the smallest total overflow (`fallbackStrategy: "bestFit"`) or the requested placement.
- `shift.limit` stops shifting once the floating element would detach from the reference; `offset` is how far it stays attached.
- `availableWidth` / `availableHeight` are the room up to the boundary minus `size.padding`, towards the side the element grows. On an axis that `shift` keeps inside the boundary it is the whole boundary; on a centered placement without `shift` it is symmetric around the reference. They are negative when the element cannot fit.
- `hide.referenceHidden` is `true` when the reference is fully clipped by its own clipping ancestors; `escaped` when the floating element is fully outside them.
- `arrow.x` / `arrow.y` are offsets inside the floating element's padding box along the cross axis. On an aligned placement with a reference too small for the arrow's padding, the floating element is moved by `alignmentOffset` so the arrow can still point at it.
- In RTL, `-start` / `-end` on `top` and `bottom` are mirrored, and so is the sign of the cross-axis offset.
- `size.apply` runs after the position is solved. If it changes the floating element's size, the position is solved once more.
- A virtual element is anything with `getBoundingClientRect()`, such as the pointer. Give it a `contextElement` for its clipping and scroll ancestors.

### Differences from Floating UI

`computePositionFromRects` matches `@floating-ui/core` with the middleware above to within 0.01px (the package tests compare both over a grid of about 700,000 cases). Intentional differences:

- The middleware order is fixed. Not available: `autoPlacement`, `inline`, `flip.mainAxis`, `flip.crossAxis: "alignment"`, `flip.fallbackAxisSideDirection`, per-axis `limitShift` toggles and function-valued options.
- When `size.apply` resizes the element, the position is solved again from the requested placement; Floating UI restarts its middleware with the flip state kept.
- [Containing blocks](#containing-blocks) are detected with more triggers, and top-layer elements (popover, modal dialog, fullscreen) ignore their ancestors.
- `hide` reports booleans only, not the offsets.

### Containing blocks

An element with one of these styles is the containing block of its `position: fixed` (and `position: absolute`) descendants, so their `x` / `y` are measured from it:

| Trigger                                                                                               | Notes                                                                 |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `transform`, `translate`, `rotate`, `scale`, `perspective`                                            | other than `none`; rotation itself is not inverted (see Limitations)  |
| `filter`, `backdrop-filter`                                                                           | not on `html`                                                         |
| `contain` with `paint`, `layout`, `strict` or `content`                                               |                                                                       |
| `offset-path` other than `none`, `content-visibility: auto \| hidden`, `transform-style: preserve-3d` |                                                                       |
| `will-change` naming one of the properties above, `contain`, `offset` or `offset-position`            | matched per token; `filter` / `backdrop-filter` are ignored on `html` |

`container-type` and `-webkit-backdrop-filter` are not triggers. Verified in Chrome only. A `display: contents` element generates no box and is skipped. Elements in the top layer ignore all of this: `"fixed"` is measured from the viewport and `"absolute"` from the document.

### Limitations

- CSS `zoom`, rotation, skew and negative scale of a containing block are not supported; render the floating element in a portal to `body` instead.
- The scale of a containing block is inferred from its bounding box versus `offsetWidth` / `offsetHeight`; a difference of 1px or less is treated as rounding.
- A classic scrollbar on the left of an RTL document is excluded from the viewport, unless the page is pinch-zoomed.

## `computePositionFromRects`

The geometry behind `computePosition`, on plain numbers. All rects share one coordinate space; `origin` and `scale` convert the result into the coordinates of a positioned ancestor.

```ts
// Type
function computePositionFromRects(
  reference: Rect,
  floating: { width: number; height: number },
  clipping: Rect,
  options?: PositionOptions, // computePosition's options, without `arrow`
  extras?: {
    origin?: Point;
    scale?: Point;
    arrow?: { width: number; height: number; padding?: Padding; parent?: Size };
    referenceClipping?: Rect; // for `hide`, default `clipping`
  },
): ComputePositionResult;

// Example
import { computePositionFromRects } from "@solid-primitives/floating";

computePositionFromRects(
  { x: 400, y: 770, width: 100, height: 20 },
  { width: 60, height: 30 },
  { x: 0, y: 0, width: 1000, height: 800 },
  { placement: "bottom", flip: true },
); // { x: 420, y: 740, placement: "top", ... }
```

## `makeAutoUpdate`

Calls `update` right away, then while the position can go stale: when an overflow ancestor of either element (or the window and visual viewport) scrolls, when the window resizes, when either element changes size, and when the reference moves on screen (an `IntersectionObserver`, like Floating UI's `layoutShift`). Returns a cleanup. Does nothing on the server.

Its signature matches `whileElementsMounted`, so it can be passed to `createFloating` as is. `autoUpdate` is an alias.

```ts
// Type
function makeAutoUpdate(
  reference: Element | VirtualElement,
  floating: HTMLElement,
  update: () => void,
  options?: {
    ancestorScroll?: boolean; // default true
    ancestorResize?: boolean; // default true
    elementResize?: boolean; // default true
    layoutShift?: boolean; // default true
    animationFrame?: boolean; // default false
  },
): () => void;

// Example
import { makeAutoUpdate, computePosition } from "@solid-primitives/floating";

Object.assign(tooltip.style, { position: "absolute", left: "0", top: "0" });
const stop = makeAutoUpdate(button, tooltip, () => {
  const { x, y } = computePosition(button, tooltip, { placement: "top" });
  Object.assign(tooltip.style, { left: `${x}px`, top: `${y}px` });
});
// later
stop();
```

### Notes

- `animationFrame: true` checks both boxes every frame and calls `update` only when they changed. Use it for an animated reference, which a transform can move without any event.
- When the reference resizes, the floating element is not observed for a frame, so a `size.apply` that resizes it cannot loop.
- An ancestor that becomes scrollable after setup does not get a scroll listener.

## `createFloating`

Reactive positioning. Every option may be a value or an accessor, and the position is recomputed when an element or option changes. On the server nothing is measured: `styles()` is the unpositioned `{ position, top: "0", left: "0" }`.

```ts
// Type
function createFloating(options: {
  reference: MaybeAccessor<Element | VirtualElement | null | undefined>;
  floating: MaybeAccessor<HTMLElement | null | undefined>;
  placement?: MaybeAccessor<Placement>;
  strategy?: MaybeAccessor<Strategy>;
  rtl?: MaybeAccessor<boolean>;
  offset?: MaybeAccessor<OffsetOptions>;
  flip?: MaybeAccessor<boolean | FlipOptions>;
  shift?: MaybeAccessor<boolean | ShiftOptions>;
  size?: MaybeAccessor<SizeOptions>;
  hide?: MaybeAccessor<boolean | HideOptions>;
  arrow?: MaybeAccessor<{ element: MaybeAccessor<Element | null | undefined>; padding?: Padding }>;
  boundary?: MaybeAccessor<Boundary>;
  rootBoundary?: MaybeAccessor<RootBoundary>;
  transform?: MaybeAccessor<boolean>; // translate() instead of top/left, default true
  whileElementsMounted?: (reference, floating, update) => (() => void) | void;
  autoUpdate?: MaybeAccessor<boolean | AutoUpdateOptions>; // shorthand for makeAutoUpdate
}): {
  x: Accessor<number>;
  y: Accessor<number>;
  placement: Accessor<Placement>;
  strategy: Accessor<Strategy>;
  middlewareData: Accessor<MiddlewareData | undefined>;
  isPositioned: Accessor<boolean>;
  styles: Accessor<{ position: Strategy; top: string; left: string; transform?: string }>;
  update: () => void;
};

// Example
import { createSignal } from "solid-js";
import { createFloating } from "@solid-primitives/floating";

function Tooltip() {
  const [reference, setReference] = createSignal<HTMLElement | null>(null);
  const [floating, setFloating] = createSignal<HTMLElement | null>(null);

  const position = createFloating({
    reference,
    floating,
    placement: "top",
    offset: 8,
    flip: true,
    shift: { padding: 8 },
    autoUpdate: true,
  });

  return (
    <>
      <button ref={setReference}>Hover me</button>
      <div ref={setFloating} style={position.styles()}>
        {position.placement()}
      </div>
    </>
  );
}
```

### Notes

- Pass the elements as signals (`ref={setReference}`) so a new element repositions.
- `whileElementsMounted` runs while both elements exist and is cleaned up when one goes away or the owner is disposed. Option changes do not restart it. It wins over `autoUpdate`.
- `styles()` values are rounded to the device pixel ratio to keep text sharp. Read `x()` / `y()` for the exact numbers.
- `isPositioned()` is `false` until the first measurement, so you can hide the element until then.
- `update()` is safe to call from event handlers and does nothing when an element is missing.
- The position signals only change when the result differs, so polling with `animationFrame` does not cause extra updates.

## Size CSS variables

`getSizeCssVars` turns `middlewareData` into `--available-width`, `--available-height` and `--transform-origin`; `applySizeCssVars` writes them to an element's inline style.

```ts
// Type
function getSizeCssVars(
  data: Pick<MiddlewareData, "availableWidth" | "availableHeight" | "transformOrigin">,
): Record<"--available-width" | "--available-height" | "--transform-origin", string>;
function applySizeCssVars(element: HTMLElement, data: typeof data): void;

// Example
const position = createFloating({ reference, floating, flip: true });

<div
  ref={setFloating}
  style={{
    ...position.styles(),
    ...(position.middlewareData() && getSizeCssVars(position.middlewareData()!)),
    "max-height": "var(--available-height)",
    "transform-origin": "var(--transform-origin)",
  }}
/>;
```

## Changelog

See [CHANGELOG.md](./CHANGELOG.md)
