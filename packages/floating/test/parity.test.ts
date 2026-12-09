/**
 * Geometry parity with Floating UI: `computePositionFromRects` against `@floating-ui/core`'s
 * `computePosition` with a rect-only platform and the middleware in the same order
 * (offset, flip, shift + limitShift, size, hide, arrow), over a grid of reference positions and
 * sizes, floating sizes, all 12 placements and option variants.
 */
import {
  arrow,
  computePosition,
  flip,
  hide,
  limitShift,
  type Middleware,
  offset,
  type Platform,
  shift,
  size,
} from "@floating-ui/core";
import { describe, expect, test } from "vitest";
import {
  computePositionFromRects,
  type Padding,
  type Placement,
  type PositionOptions,
  type Rect,
  type ShiftOptions,
  type Size,
} from "../src/index.js";

const PLACEMENTS: Placement[] = ["top", "right", "bottom", "left"].flatMap(side => [
  side as Placement,
  `${side}-start` as Placement,
  `${side}-end` as Placement,
]);
const CLIPS: Rect[] = [
  { x: 0, y: 0, width: 1000, height: 800 },
  { x: 40, y: 25, width: 700, height: 500 },
];
const REF_X = [-150, 0, 20, 300, 650, 800, 950, 1100];
const REF_Y = [-60, 10, 350, 480, 700, 780, 900];
const REF_SIZES: Size[] = [
  { width: 100, height: 30 },
  { width: 20, height: 20 },
  { width: 600, height: 40 },
  { width: 30, height: 300 },
];
const FLOATING_SIZES: Size[] = [
  { width: 180, height: 120 },
  { width: 400, height: 500 },
  { width: 1100, height: 100 },
  { width: 24, height: 24 },
];
const ARROW: Size = { width: 30, height: 14 };

type Variant = PositionOptions & { arrow?: { padding?: Padding } };

/** Kobalte's popper: gutter + arrow offset, skidding on both axes, padding 8 everywhere. */
const kobalte = (o: Partial<Variant> = {}): Variant => ({
  offset: { mainAxis: 7, crossAxis: 0, alignmentAxis: 0 },
  flip: { padding: 8 },
  shift: { padding: 8 },
  size: { padding: 8 },
  ...o,
});

const VARIANTS: Record<string, Variant> = {
  "no middleware": {},
  flip: { flip: true },
  "flip crossAxis false": { flip: { crossAxis: false } },
  "flip flipAlignment false": { flip: { flipAlignment: false, padding: 8 } },
  "flip fallbacks top bottom right": { flip: { fallbackPlacements: ["top", "bottom", "right"] } },
  "flip fallbacks [] (disabled)": { flip: { fallbackPlacements: [] } },
  "flip initialPlacement strategy": { flip: { fallbackStrategy: "initialPlacement" } },
  "flip padding object": { flip: { padding: { top: 30, left: 5, right: 50 } } },
  "offset number": { offset: 10, flip: true, shift: true },
  "offset crossAxis": { offset: { mainAxis: 6, crossAxis: 15 }, flip: true },
  "offset alignmentAxis": { offset: { mainAxis: 6, crossAxis: 4, alignmentAxis: -20 }, flip: true },
  shift: { shift: true },
  "shift crossAxis": { shift: { crossAxis: true, padding: 5 } },
  "shift no axes": { shift: { mainAxis: false } },
  "shift limit": { flip: true, shift: { limit: true, padding: 8 } },
  "shift limit offset": { shift: { limit: { offset: 15 } }, offset: 8 },
  "shift limit offsets both axes": {
    offset: { mainAxis: 10, alignmentAxis: 5 },
    shift: { crossAxis: true, limit: { offset: { mainAxis: 12, crossAxis: 6 } } },
  },
  "size padding": { size: { padding: { top: 10, bottom: 20, left: 4 } } },
  arrow: { arrow: {} },
  "arrow padding": { arrow: { padding: 8 }, flip: true, shift: true },
  "arrow padding object": { arrow: { padding: { left: 30, right: 2, top: 12 } }, shift: true },
  "arrow large padding": { arrow: { padding: 200 }, shift: { limit: true } },
  hide: { hide: true, flip: true, shift: true },
  "hide padding": { hide: { padding: 12 }, shift: { crossAxis: true } },
  "hide negative padding": { hide: { padding: -8 } },
  rtl: { rtl: true, flip: true, shift: true },
  "rtl offset arrow": {
    rtl: true,
    offset: { mainAxis: 4, crossAxis: 9, alignmentAxis: 12 },
    flip: { padding: 8 },
    shift: { padding: 8, limit: true },
    arrow: { padding: 4 },
  },
  "kobalte defaults": kobalte(),
  "kobalte arrow + skidding": kobalte({
    offset: { mainAxis: 15, crossAxis: 12, alignmentAxis: 12 },
    arrow: { padding: 4 },
    hide: true,
  }),
  "kobalte flip list": kobalte({
    flip: { padding: 8, fallbackPlacements: ["top", "bottom", "right"] },
  }),
  "kobalte no slide": kobalte({ shift: false }),
  "kobalte overlap": kobalte({ shift: { crossAxis: true, padding: 8 } }),
  "kobalte rtl": kobalte({ rtl: true, arrow: { padding: 4 } }),
};

/** Allowed absolute difference, for floating-point error only. */
const TOLERANCE = 0.01;

const optionsOf = <T extends object>(value: boolean | T | undefined): T | undefined =>
  value === true ? ({} as T) : value || undefined;

async function floatingUi(
  reference: Rect,
  floating: Size,
  clip: Rect,
  placement: Placement,
  v: Variant,
) {
  const arrowEl = {};
  const platform: Platform = {
    getElementRects: () => ({ reference, floating: { x: 0, y: 0, ...floating } }),
    getClippingRect: () => clip,
    getDimensions: el => (el === arrowEl ? ARROW : floating),
    isRTL: () => !!v.rtl,
  };
  let available = { width: NaN, height: NaN };
  const shiftOptions = optionsOf<ShiftOptions>(v.shift);
  const limit = optionsOf(shiftOptions?.limit);
  const hideOptions = optionsOf(v.hide);
  const middleware: (Middleware | false)[] = [
    v.offset !== undefined && offset(v.offset),
    !!v.flip && flip(optionsOf(v.flip) as Parameters<typeof flip>[0]),
    !!shiftOptions &&
      shift({ ...shiftOptions, limiter: limit ? limitShift({ offset: limit.offset }) : undefined }),
    size({
      padding: v.size?.padding,
      apply: ({ availableWidth, availableHeight }) => {
        available = { width: availableWidth, height: availableHeight };
      },
    }),
    !!hideOptions && hide({ strategy: "referenceHidden", ...hideOptions }),
    !!hideOptions && hide({ strategy: "escaped", ...hideOptions }),
    !!v.arrow && arrow({ element: arrowEl, padding: v.arrow.padding }),
  ];
  const result = await computePosition({}, {}, { placement, middleware, platform });
  const { arrow: a, hide: h, shift: s } = result.middlewareData;
  return {
    placement: result.placement,
    x: result.x,
    y: result.y,
    availableWidth: available.width,
    availableHeight: available.height,
    shiftX: s?.x ?? 0,
    shiftY: s?.y ?? 0,
    arrowX: a?.x,
    arrowY: a?.y,
    centerOffset: a?.centerOffset,
    alignmentOffset: a?.alignmentOffset,
    referenceHidden: h?.referenceHidden,
    escaped: h?.escaped,
  };
}

function primitive(reference: Rect, floating: Size, clip: Rect, placement: Placement, v: Variant) {
  const { arrow: arrowOptions, ...options } = v;
  const result = computePositionFromRects(
    reference,
    floating,
    clip,
    { ...options, placement },
    arrowOptions ? { arrow: { ...ARROW, padding: arrowOptions.padding } } : {},
  );
  const { arrow: a, hide: h, shift: s } = result.middlewareData;
  return {
    placement: result.placement,
    x: result.x,
    y: result.y,
    availableWidth: result.middlewareData.availableWidth,
    availableHeight: result.middlewareData.availableHeight,
    shiftX: s.x,
    shiftY: s.y,
    arrowX: a?.x,
    arrowY: a?.y,
    centerOffset: a?.centerOffset,
    alignmentOffset: a?.alignmentOffset,
    referenceHidden: h?.referenceHidden,
    escaped: h?.escaped,
  };
}

const same = (a: unknown, b: unknown) =>
  typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < TOLERANCE : a === b;

let total = 0;

describe("parity with @floating-ui/core", () => {
  test.each(Object.entries(VARIANTS))("%s", async (_, variant) => {
    const differences: string[] = [];
    for (const clip of CLIPS)
      for (const x of REF_X)
        for (const y of REF_Y)
          for (const refSize of REF_SIZES)
            for (const floating of FLOATING_SIZES)
              for (const placement of PLACEMENTS) {
                const reference = { x, y, ...refSize };
                const expected = await floatingUi(reference, floating, clip, placement, variant);
                const actual = primitive(reference, floating, clip, placement, variant);
                total++;
                const fields = Object.keys(expected).filter(
                  k =>
                    !same(expected[k as keyof typeof expected], actual[k as keyof typeof actual]),
                );
                if (fields.length)
                  differences.push(
                    `${placement} ref=${JSON.stringify(reference)} fl=${floating.width}x${floating.height} clip=${clip.width}x${clip.height}: ` +
                      fields
                        .map(
                          k =>
                            `${k} ${expected[k as keyof typeof expected]} != ${actual[k as keyof typeof actual]}`,
                        )
                        .join(", "),
                  );
              }
    expect(differences.length, differences.slice(0, 5).join("\n")).toBe(0);
  });

  test("covers the whole grid", () => {
    expect(total).toBe(
      Object.keys(VARIANTS).length *
        CLIPS.length *
        REF_X.length *
        REF_Y.length *
        REF_SIZES.length *
        FLOATING_SIZES.length *
        PLACEMENTS.length,
    );
  });
});
