/**
 * Decoder for Shopify's encoded option-value tries
 * (`Product.encodedVariantExistence` / `Product.encodedVariantAvailability`).
 *
 * Adapted from Shopify Hydrogen (MIT):
 * https://github.com/Shopify/hydrogen — `packages/hydrogen-react/src/optionValueDecoder.ts`
 * (and its successor in `packages/hydrogen/src/core/product/options.ts`).
 * Copyright (c) Shopify Inc. Licensed under the MIT License.
 *
 * V1 encoding: option value index combinations are encoded as a trie.
 *  - `:` descends to the next option, e.g. `0:1` = [0, 1].
 *  - `,` ends a repeated prefix; consecutive commas pop multiple levels.
 *  - ` ` separates non-contiguous values at the same level, e.g. `0 4`.
 *  - `-` is an inclusive range at the same level, e.g. `0-2` = 0, 1, 2.
 *
 * Example: `v1_0:0-1,1:0 2,` decodes to `[[0,0],[0,1],[1,0],[1,2]]`.
 *
 * Indices refer to positions in `product.options` and, within an option, to
 * positions in that option's full `values` list (Shopify's `optionValues`),
 * so adapters must keep both lists in engine order.
 */
import { createBoundedCache } from "../internal/shared.ts";
import type { ProductOption, Selection, VariantMatrix } from "../types.ts";

const V1_PREFIX = "v1_";
const MAX_COMBINATIONS = 100_000;

function parseIndex(slice: string): number {
  if (!slice) return 0;
  const n = Number.parseInt(slice, 10);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new Error(`Invalid option value index: "${slice.slice(0, 16)}"`);
  return n;
}

/** Linear backwards scan for trailing ASCII digits (avoids polynomial `/\d+$/` backtracking). */
function trailingDigits(field: string): string | undefined {
  let i = field.length;
  while (i > 0) {
    const c = field.charCodeAt(i - 1);
    if (c < 48 || c > 57) break;
    i--;
  }
  return i < field.length ? field.slice(i) : undefined;
}

/**
 * Decode a Shopify encoded variant field into option value index combinations.
 * Empty / nullish input decodes to `[]`. Throws on an unknown encoding prefix or excessive expansion.
 */
export function decodeEncodedVariant(encoded: string | null | undefined): number[][] {
  if (!encoded) return [];
  if (encoded.startsWith(V1_PREFIX)) return decodeV1(encoded.slice(V1_PREFIX.length));
  throw new Error(`Unsupported option value encoding: "${encoded.slice(0, 8)}"`);
}

function decodeV1(rawField: string): number[][] {
  const field =
    rawField.length >= 2 && rawField.startsWith('"') && rawField.endsWith('"')
      ? rawField.slice(1, -1)
      : rawField;
  const tokenizer = /[ :,-]/g;
  const options: number[][] = [];
  const current: number[] = [];
  let index = 0;
  let depth = 0;
  let rangeStart: number | null = null;
  let token: RegExpExecArray | null;

  const pushCurrent = () => {
    if (options.length >= MAX_COMBINATIONS)
      throw new Error(`Encoded variant exceeds ${MAX_COMBINATIONS} combinations`);
    options.push([...current]);
  };

  while ((token = tokenizer.exec(field))) {
    const operation = token[0];
    const valueIndex = parseIndex(field.slice(index, token.index));

    if (rangeStart !== null) {
      if (valueIndex - rangeStart > MAX_COMBINATIONS - options.length)
        throw new Error(`Encoded variant exceeds ${MAX_COMBINATIONS} combinations`);
      // close a pending `a-b` range: emit a..b-1; b is handled below like any value
      for (; rangeStart < valueIndex; rangeStart++) {
        current[depth] = rangeStart;
        pushCurrent();
      }
      rangeStart = null;
    }

    current[depth] = valueIndex;

    if (operation === "-") {
      rangeStart = valueIndex;
    } else if (operation === ":") {
      depth++;
    } else {
      // gap, or the first comma closing a leaf level, emits the current combination
      if (operation === " " || (operation === "," && field[token.index - 1] !== ",")) {
        pushCurrent();
      }
      if (operation === "," && depth > 0) {
        current.pop();
        depth--;
      }
    }
    index = tokenizer.lastIndex;
  }

  // The loop only visits control characters; a trailing index is handled here.
  const trailing = trailingDigits(field);
  if (trailing) {
    const finalIndex = parseIndex(trailing);
    if (rangeStart !== null) {
      if (finalIndex - rangeStart + 1 > MAX_COMBINATIONS - options.length)
        throw new Error(`Encoded variant exceeds ${MAX_COMBINATIONS} combinations`);
      for (; rangeStart <= finalIndex; rangeStart++) {
        current[depth] = rangeStart;
        pushCurrent();
      }
    } else {
      // Keep the full path for an un-terminated multi-level encoding (`0:1`).
      current[depth] = finalIndex;
      pushCurrent();
    }
  }

  return options;
}

type DecodedEntry = { combos: number[][]; prefixes?: Set<string> };
const decodedCache = createBoundedCache<string, DecodedEntry>(64);

function getEntry(encoded: string): DecodedEntry {
  let entry = decodedCache.get(encoded);
  if (!entry) {
    entry = { combos: decodeEncodedVariant(encoded) };
    decodedCache.set(encoded, entry);
  }
  return entry;
}

function prefixSet(encoded: string): Set<string> {
  const entry = getEntry(encoded);
  if (!entry.prefixes) {
    const set = new Set<string>();
    for (const combo of entry.combos) {
      for (let i = 1; i <= combo.length; i++) set.add(combo.slice(0, i).join(","));
    }
    entry.prefixes = set;
  }
  return entry.prefixes;
}

/**
 * Whether an option value index combination is present in an encoded field.
 * A partial (prefix) combination returns true if any full combination starts with it,
 * e.g. `[0]` is true if any variant uses value 0 of the first option. Empty input is false.
 */
export function isOptionValueCombinationInEncodedVariant(
  targetIndices: number[],
  encoded: string,
): boolean {
  if (targetIndices.length === 0) return false;
  return prefixSet(encoded).has(targetIndices.join(","));
}

/** @internal Serializable representation of a Shopify encoded variant matrix for SSR hydration. */
export interface EncodedMatrixSeed {
  options: ProductOption[];
  existence: string;
  availability: string;
}

const matrixSeeds = new WeakMap<VariantMatrix, EncodedMatrixSeed>();

/** @internal Returns the serializable seed for a matrix created by `makeEncodedVariantMatrix`. */
export const getEncodedMatrixSeed = (matrix: VariantMatrix): EncodedMatrixSeed | undefined =>
  matrixSeeds.get(matrix);

/**
 * Build a {@link VariantMatrix} oracle from Shopify's encoded existence and availability
 * fields. `options` must be in engine order with every value listed (indices are positional).
 *
 * Selections may be partial: a query is true when any encoded combination matches every
 * selected option. Selection keys that are not option names are ignored; a value label that
 * is not in the option's values makes the query false.
 */
export function makeEncodedVariantMatrix(
  options: ProductOption[],
  existence: string,
  availability: string,
): VariantMatrix {
  const toConstraints = (selection: Selection): [number, number][] | null => {
    const constraints: [number, number][] = [];
    for (let o = 0; o < options.length; o++) {
      const option = options[o]!;
      const label = Object.hasOwn(selection, option.name) ? selection[option.name] : undefined;
      if (label === undefined || label === "") continue;
      const v = option.values.findIndex(value => value.label === label);
      if (v === -1) return null;
      constraints.push([o, v]);
    }
    return constraints;
  };

  const query = (encoded: string, selection: Selection) => {
    const constraints = toConstraints(selection);
    if (!constraints) return false;
    // fast path: constraints form a contiguous prefix from option 0
    if (constraints.length > 0 && constraints.every(([o], i) => o === i)) {
      return prefixSet(encoded).has(constraints.map(([, v]) => v).join(","));
    }
    return getEntry(encoded).combos.some(combo => constraints.every(([o, v]) => combo[o] === v));
  };

  const matrix: VariantMatrix = {
    exists: selection => query(existence, selection),
    available: selection => query(availability, selection),
  };
  matrixSeeds.set(matrix, { options, existence, availability });
  return matrix;
}
