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
import type { ProductOption, Selection, VariantMatrix } from "../types.ts";

const V1_PREFIX = "v1_";

/**
 * Decode a Shopify encoded variant field into option value index combinations.
 * Empty / nullish input decodes to `[]`. Throws on an unknown encoding prefix.
 */
export function decodeEncodedVariant(encoded: string | null | undefined): number[][] {
  if (!encoded) return [];
  if (encoded.startsWith(V1_PREFIX)) return decodeV1(encoded.slice(V1_PREFIX.length));
  throw new Error(`Unsupported option value encoding: "${encoded.slice(0, 8)}"`);
}

function decodeV1(field: string): number[][] {
  const tokenizer = /[ :,-]/g;
  const options: number[][] = [];
  const current: number[] = [];
  let index = 0;
  let depth = 0;
  let rangeStart: number | null = null;
  let token: RegExpExecArray | null;

  while ((token = tokenizer.exec(field))) {
    const operation = token[0];
    const valueIndex = Number.parseInt(field.slice(index, token.index), 10) || 0;

    if (rangeStart !== null) {
      // close a pending `a-b` range: emit a..b-1; b is handled below like any value
      for (; rangeStart < valueIndex; rangeStart++) {
        current[depth] = rangeStart;
        options.push([...current]);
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
        options.push([...current]);
      }
      if (operation === ",") {
        current.pop();
        depth--;
      }
    }
    index = tokenizer.lastIndex;
  }

  // The loop only visits control characters; a trailing index is handled here.
  const trailing = field.match(/\d+$/);
  if (trailing) {
    const finalIndex = Number.parseInt(trailing[0], 10);
    if (rangeStart !== null) {
      for (; rangeStart <= finalIndex; rangeStart++) {
        current[depth] = rangeStart;
        options.push([...current]);
      }
    } else {
      // Hydrogen-react pushed `[finalIndex]` here, which drops the prefix for an
      // un-terminated multi-level encoding (`0:1`); keep the full path instead
      // (matches the newer Hydrogen implementation).
      current[depth] = finalIndex;
      options.push([...current]);
    }
  }

  return options;
}

// Small bounded cache: encoded strings are per-product and can be large.
const CACHE_LIMIT = 64;
const prefixCache = new Map<string, Set<string>>();

function prefixSet(encoded: string): Set<string> {
  let set = prefixCache.get(encoded);
  if (set) return set;
  set = new Set<string>();
  for (const combo of decodeEncodedVariant(encoded)) {
    for (let i = 1; i <= combo.length; i++) set.add(combo.slice(0, i).join(","));
  }
  if (prefixCache.size >= CACHE_LIMIT) {
    const oldest = prefixCache.keys().next().value;
    if (oldest !== undefined) prefixCache.delete(oldest);
  }
  prefixCache.set(encoded, set);
  return set;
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
  let existing: number[][] | undefined;
  let available: number[][] | undefined;
  const existingPrefixes = (): Set<string> => prefixSet(existence);
  const availablePrefixes = (): Set<string> => prefixSet(availability);

  const toConstraints = (selection: Selection): [number, number][] | null => {
    const constraints: [number, number][] = [];
    for (let o = 0; o < options.length; o++) {
      const option = options[o]!;
      const label = selection[option.name];
      if (label === undefined || label === "") continue;
      const v = option.values.findIndex(value => value.label === label);
      if (v === -1) return null;
      constraints.push([o, v]);
    }
    return constraints;
  };

  const query = (combos: () => number[][], prefixes: () => Set<string>, selection: Selection) => {
    const constraints = toConstraints(selection);
    if (!constraints) return false;
    // fast path: constraints form a contiguous prefix from option 0
    if (constraints.length > 0 && constraints.every(([o], i) => o === i)) {
      return prefixes().has(constraints.map(([, v]) => v).join(","));
    }
    return combos().some(combo => constraints.every(([o, v]) => combo[o] === v));
  };

  return {
    exists: selection =>
      query(() => (existing ??= decodeEncodedVariant(existence)), existingPrefixes, selection),
    available: selection =>
      query(() => (available ??= decodeEncodedVariant(availability)), availablePrefixes, selection),
  };
}
