import { describe, expect, it } from "vitest";
import {
  decodeEncodedVariant,
  isOptionValueCombinationInEncodedVariant,
  makeEncodedVariantMatrix,
} from "../src/product/encoded-variant.ts";
import {
  buildOptionMatrix,
  defaultSelection,
  isSelectionComplete,
  resolveVariant,
  selectionFromParams,
  selectionToParams,
} from "../src/product/variants.ts";
import type { Product, ProductOption, Variant, VariantMatrix } from "../src/types.ts";

// ---------------------------------------------------------------------------
// Hydrogen test vectors (packages/hydrogen-react/src/optionValueDecoder.test.ts, MIT)
// ---------------------------------------------------------------------------

function generateCombinations(depth: number, width: number, exclusions: number[][] = []) {
  const out: number[][] = [];
  const excluded = (a: number[]) =>
    exclusions.some(e => e.length === a.length && e.every((v, i) => v === a[i]));
  const gen = (cur: number[]) => {
    if (cur.length === depth) {
      if (!excluded(cur)) out.push([...cur]);
      return;
    }
    for (let i = 0; i < width; i++) {
      cur.push(i);
      gen(cur);
      cur.pop();
    }
  };
  gen([]);
  return out;
}

describe("isOptionValueCombinationInEncodedVariant", () => {
  const ENC = "v1_0:0:0,,1:1:1,,2:2:2,,";
  it("full combination present", () => {
    expect(isOptionValueCombinationInEncodedVariant([0, 0, 0], ENC)).toBe(true);
  });
  it("partial combination present", () => {
    expect(isOptionValueCombinationInEncodedVariant([0], ENC)).toBe(true);
    expect(isOptionValueCombinationInEncodedVariant([2, 2], ENC)).toBe(true);
  });
  it("combination absent", () => {
    expect(isOptionValueCombinationInEncodedVariant([0, 0, 1], ENC)).toBe(false);
  });
  it("empty target is false", () => {
    expect(isOptionValueCombinationInEncodedVariant([], ENC)).toBe(false);
  });
});

describe("decodeEncodedVariant v1", () => {
  const P = "v1_";
  it("empty encoding", () => expect(decodeEncodedVariant(P)).toStrictEqual([]));
  it("nullish / empty string", () => {
    expect(decodeEncodedVariant("")).toStrictEqual([]);
    expect(decodeEncodedVariant(null)).toStrictEqual([]);
  });
  it("throws on unknown prefix", () => {
    expect(() => decodeEncodedVariant("v2_0:0")).toThrow(/Unsupported/);
    expect(() => decodeEncodedVariant("0:0")).toThrow();
  });
  it("single value", () => expect(decodeEncodedVariant(`${P}0`)).toStrictEqual([[0]]));
  it("1-d range", () =>
    expect(decodeEncodedVariant(`${P}0-9`)).toStrictEqual(
      Array.from({ length: 10 }, (_, i) => [i]),
    ));
  it("1-d ranges with gaps", () =>
    expect(decodeEncodedVariant(`${P}0-2 4-6 8-10`)).toStrictEqual([
      [0],
      [1],
      [2],
      [4],
      [5],
      [6],
      [8],
      [9],
      [10],
    ]));
  it("1-d gaps without ranges", () =>
    expect(decodeEncodedVariant(`${P}0 2`)).toStrictEqual([[0], [2]]));
  it("2-d no gaps", () =>
    expect(decodeEncodedVariant(`${P}0:0-2,1:0-2,2:0-2,`)).toStrictEqual(
      generateCombinations(2, 3),
    ));
  it("2-d gaps", () =>
    expect(decodeEncodedVariant(`${P}0:0-1,1:0 2,2:1-2,`)).toStrictEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 2],
      [2, 1],
      [2, 2],
    ]));
  it("2-d gaps no ranges", () =>
    expect(decodeEncodedVariant(`${P}0:0-1,1:0 2,2:1 3,`)).toStrictEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 2],
      [2, 1],
      [2, 3],
    ]));
  it("3-d no gaps", () =>
    expect(
      decodeEncodedVariant(`${P}0:0:0-2,1:0-2,2:0-2,,1:0:0-2,1:0-2,2:0-2,,2:0:0-2,1:0-2,2:0-2,,`),
    ).toStrictEqual(generateCombinations(3, 3)));
  it("3-d gaps", () =>
    expect(
      decodeEncodedVariant(`${P}0:0:0-2,1:0-2,2:0-1,,1:0:0 2,1:0-2,2:0-2,,2:0:0-2,1:0-2,2:0-1,`),
    ).toStrictEqual(
      generateCombinations(3, 3, [
        [1, 0, 1],
        [2, 2, 2],
        [0, 2, 2],
      ]),
    ));
  it("4-d no gaps (Hydrogen vector, quoted)", () =>
    expect(
      decodeEncodedVariant(
        `${P}"0:0:0:0-2,1:0-2,2:0-2,,1:0:0-2,1:0-2,2:0-2,,2:0:0-2,1:0-2,2:0-2,,,1:0:0:0-2,1:0-2,2:0-2,,1:0:0-2,1:0-2,2:0-2,,2:0:0-2,1:0-2,2:0-2,,,2:0:0:0-2,1:0-2,2:0-2,,1:0:0-2,1:0-2,2:0-2,,2:0:0-2,1:0-2,2:0-2,,,"`,
      ),
    ).toStrictEqual(generateCombinations(4, 3)));
  it("4-d gaps", () =>
    expect(
      decodeEncodedVariant(
        `${P}0:0:0:0-2,1:0-2,2:0-2,,1:0:0-2,1:0-2,2:0-2,,2:0:0-2,1:0-2,2:0 2,,,1:0:0:0-2,1:1-2,2:0-2,,1:0:0-2,1:0-2,2:0-2,,2:0:0-2,1:0-2,2:0-2,,,2:0:0:0-2,1:0-2,2:0-2,,1:0:0-2,1:0-2,2:0-2,,2:0:0-2,1:0-2,2:1-2,,,`,
      ),
    ).toStrictEqual(
      generateCombinations(4, 3, [
        [1, 0, 1, 0],
        [2, 2, 2, 0],
        [0, 2, 2, 1],
      ]),
    ));
  it("un-terminated multi-level trailing index keeps its prefix", () =>
    expect(decodeEncodedVariant(`${P}0:1`)).toStrictEqual([[0, 1]]));
  it("rejects excessive range expansion and invalid indices", () => {
    expect(() => decodeEncodedVariant(`${P}0-999999,`)).toThrow(/exceeds/i);
    expect(() => decodeEncodedVariant(`${P}abc,`)).toThrow(/Invalid/i);
  });
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const opt = (name: string, labels: string[]): ProductOption => ({
  id: name,
  name,
  values: labels.map(label => ({ id: `${name}-${label}`, label })),
});

const variant = (id: string, selection: Record<string, string>, forSale = true): Variant => ({
  id,
  title: Object.values(selection).join(" / "),
  selection,
  availability: { forSale },
});

const OPTIONS = [opt("Color", ["Red", "Blue", "Green"]), opt("Size", ["S", "M"])];

// Red/S, Red/M (sold out), Blue/S (sold out), Green/M. Missing: Blue/M, Green/S.
const VARIANTS = [
  variant("red-s", { Color: "Red", Size: "S" }),
  variant("red-m", { Color: "Red", Size: "M" }, false),
  variant("blue-s", { Color: "Blue", Size: "S" }, false),
  variant("green-m", { Color: "Green", Size: "M" }),
];

const product = (over: Partial<Product> = {}): Product => ({
  id: "p",
  title: "Tee",
  images: [],
  options: OPTIONS,
  variants: VARIANTS,
  variantsComplete: true,
  ...over,
});

const state = (p: Product, sel: Record<string, string>, name: string, label: string) =>
  buildOptionMatrix(p, sel)
    .find(o => o.name === name)!
    .values.find(v => v.value.label === label)!;

// ---------------------------------------------------------------------------
// resolveVariant
// ---------------------------------------------------------------------------

describe("resolveVariant", () => {
  it("returns undefined until the selection is complete", () => {
    expect(resolveVariant(product(), {})).toBeUndefined();
    expect(resolveVariant(product(), { Color: "Red" })).toBeUndefined();
    expect(resolveVariant(product(), { Color: "Red", Size: "" })).toBeUndefined();
    expect(isSelectionComplete(product(), { Color: "Red" })).toBe(false);
  });

  it("resolves an exact match, including unavailable variants", () => {
    expect(resolveVariant(product(), { Color: "Red", Size: "S" })?.id).toBe("red-s");
    expect(resolveVariant(product(), { Color: "Red", Size: "M" })?.id).toBe("red-m");
  });

  it("is case-sensitive on option name and value", () => {
    expect(resolveVariant(product(), { color: "Red", Size: "S" })).toBeUndefined();
    expect(resolveVariant(product(), { Color: "red", Size: "S" })).toBeUndefined();
  });

  it("ignores keys that are not product options", () => {
    expect(resolveVariant(product(), { Color: "Red", Size: "S", utm: "x" })?.id).toBe("red-s");
  });

  it("returns undefined for a non-existent combination", () => {
    expect(resolveVariant(product(), { Color: "Blue", Size: "M" })).toBeUndefined();
  });

  it("first-available fallback matches the partial selection", () => {
    const o = { fallback: "first-available" } as const;
    expect(resolveVariant(product(), {}, o)?.id).toBe("red-s");
    expect(resolveVariant(product(), { Size: "M" }, o)?.id).toBe("green-m");
    expect(resolveVariant(product(), { Color: "Blue" }, o)).toBeUndefined();
    // complete but non-existent: nothing matches the full selection
    expect(resolveVariant(product(), { Color: "Blue", Size: "M" }, o)).toBeUndefined();
    // complete exact match wins even if unavailable
    expect(resolveVariant(product(), { Color: "Red", Size: "M" }, o)?.id).toBe("red-m");
  });

  it("a product with no options resolves to its first variant", () => {
    const p = product({ options: [], variants: [variant("only", {})] });
    expect(resolveVariant(p, {})?.id).toBe("only");
  });
});

// ---------------------------------------------------------------------------
// buildOptionMatrix
// ---------------------------------------------------------------------------

describe("buildOptionMatrix", () => {
  it("returns one row per option, in order, with selected flags", () => {
    const m = buildOptionMatrix(product(), { Color: "Red" });
    expect(m.map(o => o.name)).toEqual(["Color", "Size"]);
    expect(m[0]!.values.map(v => v.selected)).toEqual([true, false, false]);
    expect(m[1]!.values.every(v => !v.selected)).toBe(true);
  });

  it("empty selection: exists/available per value", () => {
    const p = product();
    expect(state(p, {}, "Color", "Blue")).toMatchObject({ exists: true, available: false });
    expect(state(p, {}, "Color", "Red")).toMatchObject({ exists: true, available: true });
    expect(state(p, {}, "Size", "M")).toMatchObject({ exists: true, available: true });
    expect(state(p, {}, "Size", "S").variantId).toBeUndefined();
  });

  it("swaps each value into the current selection", () => {
    const p = product();
    const sel = { Color: "Blue", Size: "S" };
    expect(state(p, sel, "Size", "M")).toMatchObject({ exists: false, available: false });
    expect(state(p, sel, "Size", "S")).toMatchObject({
      exists: true,
      available: false,
      selected: true,
      variantId: "blue-s",
    });
    expect(state(p, sel, "Color", "Red")).toMatchObject({
      exists: true,
      available: true,
      variantId: "red-s",
    });
    expect(state(p, sel, "Color", "Green")).toMatchObject({ exists: false, available: false });
  });

  it("is case-sensitive", () => {
    const m = buildOptionMatrix(product(), { Color: "red" });
    expect(m[0]!.values.every(v => !v.selected)).toBe(true);
    // "red" matches nothing, so every Size candidate is non-existent
    expect(m[1]!.values.every(v => !v.exists)).toBe(true);
  });

  it("variantsComplete=false: unknown combinations are reported as exists/available", () => {
    const p = product({ variantsComplete: false });
    expect(state(p, { Color: "Blue" }, "Size", "M")).toMatchObject({
      exists: true,
      available: true,
    });
    // partial candidate whose loaded variants are all sold out could have unloaded ones
    expect(state(p, {}, "Color", "Blue")).toMatchObject({ exists: true, available: true });
    // complete candidate with a known variant keeps that variant's availability
    expect(state(p, { Color: "Blue" }, "Size", "S")).toMatchObject({
      exists: true,
      available: false,
      variantId: "blue-s",
    });
  });

  it("matrix takes precedence over the variant scan", () => {
    const calls: Record<string, string>[] = [];
    const matrix: VariantMatrix = {
      exists: s => (calls.push(s), true),
      available: s => s.Color !== "Red",
    };
    const p = product({ matrix });
    expect(state(p, { Size: "M" }, "Color", "Blue")).toMatchObject({
      exists: true, // variant scan would say false (Blue/M missing)
      available: true,
    });
    expect(state(p, {}, "Color", "Red")).toMatchObject({ exists: true, available: false });
    expect(calls).toContainEqual({ Size: "M", Color: "Blue" });
  });

  it("works with an encoded matrix and still reports variantId when loaded", () => {
    // Red/S, Red/M, Blue/S, Green/M exist; available: Red/S, Green/M
    const matrix = makeEncodedVariantMatrix(OPTIONS, "v1_0:0-1,1:0,2:1,", "v1_0:0,2:1,");
    const p = product({ matrix, variants: [VARIANTS[0]!], variantsComplete: false });
    expect(state(p, { Color: "Blue" }, "Size", "M")).toMatchObject({
      exists: false,
      available: false,
    });
    expect(state(p, { Color: "Red" }, "Size", "M")).toMatchObject({
      exists: true,
      available: false,
    });
    expect(state(p, { Color: "Red" }, "Size", "S")).toMatchObject({
      exists: true,
      available: true,
      variantId: "red-s",
    });
  });

  it("passes linkedProductHandle through", () => {
    const options = [
      {
        id: "c",
        name: "Color",
        values: [
          { id: "r", label: "Red" },
          { id: "b", label: "Blue", linkedProductHandle: "tee-blue" },
        ],
      },
    ];
    const p = product({ options, variants: [variant("r", { Color: "Red" })] });
    const row = buildOptionMatrix(p, {})[0]!;
    expect(row.values[1]!.linkedProductHandle).toBe("tee-blue");
    expect("linkedProductHandle" in row.values[0]!).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// makeEncodedVariantMatrix
// ---------------------------------------------------------------------------

describe("makeEncodedVariantMatrix", () => {
  const m = makeEncodedVariantMatrix(OPTIONS, "v1_0:0-1,1:0,2:1,", "v1_0:0,2:1,");
  it("maps full selections to indices", () => {
    expect(m.exists({ Color: "Red", Size: "M" })).toBe(true);
    expect(m.exists({ Color: "Blue", Size: "M" })).toBe(false);
    expect(m.available({ Color: "Red", Size: "M" })).toBe(false);
    expect(m.available({ Color: "Green", Size: "M" })).toBe(true);
  });
  it("supports partial selections, including non-prefix ones", () => {
    expect(m.exists({ Color: "Blue" })).toBe(true);
    expect(m.available({ Color: "Blue" })).toBe(false);
    expect(m.exists({ Size: "S" })).toBe(true);
    expect(m.available({ Size: "S" })).toBe(true);
    expect(m.exists({})).toBe(true);
  });
  it("unknown value label is false; unknown option name is ignored", () => {
    expect(m.exists({ Color: "Purple" })).toBe(false);
    expect(m.exists({ Color: "red" })).toBe(false);
    expect(m.exists({ Material: "Cotton", Color: "Red" })).toBe(true);
  });
  it("empty availability means nothing is available", () => {
    const none = makeEncodedVariantMatrix(OPTIONS, "v1_0:0-1,1:0,2:1,", "v1_");
    expect(none.available({})).toBe(false);
    expect(none.exists({})).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// defaultSelection / params
// ---------------------------------------------------------------------------

describe("defaultSelection", () => {
  it("uses the first available variant", () => {
    const p = product({ variants: [VARIANTS[1]!, VARIANTS[3]!] });
    expect(defaultSelection(p)).toEqual({ Color: "Green", Size: "M" });
  });
  it("falls back to the first variant, then {}", () => {
    expect(defaultSelection(product({ variants: [VARIANTS[1]!] }))).toEqual({
      Color: "Red",
      Size: "M",
    });
    expect(defaultSelection(product({ variants: [] }))).toEqual({});
  });
  it("returns a copy", () => {
    const p = product();
    defaultSelection(p).Color = "X";
    expect(p.variants[0]!.selection.Color).toBe("Red");
  });
});

describe("selection params", () => {
  it("reads only allowlisted names, exact case, skipping empties", () => {
    const params = new URLSearchParams("Color=Red&size=M&Size=&utm_source=x");
    expect(selectionFromParams(params, ["Color", "Size"])).toEqual({ Color: "Red" });
  });

  it("writes into a copy of base and keeps unrelated params", () => {
    const base = new URLSearchParams("q=tee&Color=Blue");
    const out = selectionToParams({ Color: "Red", Size: "M L" }, base);
    expect(out.get("q")).toBe("tee");
    expect(out.get("Color")).toBe("Red");
    expect(out.get("Size")).toBe("M L");
    expect(base.get("Color")).toBe("Blue");
  });

  it("with an allowlist, removes deselected options and skips others", () => {
    const base = new URLSearchParams("q=tee&Color=Blue&Size=S");
    const out = selectionToParams({ Size: "M", utm: "x" }, base, ["Color", "Size"]);
    expect(out.toString()).toBe("q=tee&Size=M");
  });

  it("round-trips", () => {
    const sel = { Color: "Red & Blue", Size: "M" };
    expect(selectionFromParams(selectionToParams(sel), ["Color", "Size"])).toEqual(sel);
  });
});
