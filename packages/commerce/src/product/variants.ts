/**
 * Pure (non-reactive, SSR-safe, runtime-agnostic) variant resolution and option-matrix helpers.
 * Option names and value labels are matched with exact case; nothing is lowercased.
 */
import type { ID, OptionValue, Product, Selection, Variant } from "../types.ts";

/** Per-value state for an option picker, computed for "the current selection with this value swapped in". */
export interface OptionValueState {
  value: OptionValue;
  /** This value is the currently selected one for its option. */
  selected: boolean;
  /** Some variant has this value combined with the other selected options. */
  exists: boolean;
  /** Some such variant is available for sale. */
  available: boolean;
  /** Set when the swapped-in selection is complete and resolves to a known variant. */
  variantId?: ID;
  /** Shopify combined listings: picking this value navigates to another product. */
  linkedProductHandle?: string;
}

/** One option row of {@link buildOptionMatrix}. */
export interface OptionState {
  id: ID;
  name: string;
  values: OptionValueState[];
}

export interface ResolveVariantOptions {
  /**
   * `"none"` (default): return `undefined` unless the selection is complete and matches a variant.
   * `"first-available"`: otherwise return the first available variant matching the selected options.
   */
  fallback?: "none" | "first-available";
}

const isSet = (selection: Selection, name: string): boolean => {
  const value = selection[name];
  return typeof value === "string" && value !== "";
};

/** Whether every option of `product` has a value in `selection`. */
export function isSelectionComplete(
  product: Pick<Product, "options">,
  selection: Selection,
): boolean {
  return product.options.every(option => isSet(selection, option.name));
}

/** Whether `variant` matches every option of `product` that `selection` sets (exact case). */
function matches(
  product: Pick<Product, "options">,
  variant: Variant,
  selection: Selection,
): boolean {
  for (const option of product.options) {
    if (!isSet(selection, option.name)) continue;
    if (variant.selection[option.name] !== selection[option.name]) return false;
  }
  return true;
}

const isAvailable = (variant: Variant): boolean => variant.availability.forSale;

/**
 * Resolve the variant for a selection by exact option name + value label.
 * Returns `undefined` until every option in `product.options` is selected, unless
 * `fallback: "first-available"` is set, in which case the first available variant that
 * matches the (partial) selection is returned. Keys that are not product options are ignored.
 */
export function resolveVariant<P extends Product>(
  product: P,
  selection: Selection,
  options?: ResolveVariantOptions,
): P["variants"][number] | undefined {
  if (isSelectionComplete(product, selection)) {
    const exact = product.variants.find(v => matches(product, v, selection));
    if (exact) return exact;
  }
  if (options?.fallback === "first-available") {
    return product.variants.find(v => isAvailable(v) && matches(product, v, selection));
  }
  return undefined;
}

/**
 * Build the per-option, per-value picker state. For each value, `exists` / `available`
 * describe the current selection with that value swapped in.
 *
 * - `product.matrix` (an engine oracle such as Shopify's encoded variants) takes precedence
 *   over scanning `product.variants`.
 * - When `variantsComplete` is `false` and there is no matrix, a combination that the loaded
 *   variants cannot confirm is **unknown** and reported as `exists: true, available: true`,
 *   so truncated variant lists never disable real options. A complete combination that does
 *   match a loaded variant uses that variant's availability.
 */
export function buildOptionMatrix(product: Product, selection: Selection): OptionState[] {
  // Only product options participate; ignore unrelated selection keys.
  const base: Selection = {};
  for (const option of product.options) {
    if (isSet(selection, option.name)) base[option.name] = selection[option.name]!;
  }
  const { matrix, variants, variantsComplete } = product;

  return product.options.map(option => ({
    id: option.id,
    name: option.name,
    values: option.values.map(value => {
      const candidate: Selection = { ...base, [option.name]: value.label };
      const complete = isSelectionComplete(product, candidate);

      let exists: boolean;
      let available: boolean;
      let exact: Variant | undefined;
      if (matrix) {
        exists = matrix.exists(candidate);
        available = matrix.available(candidate);
        if (complete) exact = variants.find(v => matches(product, v, candidate));
      } else {
        const matching = variants.filter(v => matches(product, v, candidate));
        exact = complete ? matching[0] : undefined;
        exists = matching.length > 0;
        available = matching.some(isAvailable);
        if (!variantsComplete) {
          if (!exists) exists = available = true;
          else if (!exact && !available) available = true;
        }
      }

      const state: OptionValueState = {
        value,
        selected: base[option.name] === value.label,
        exists,
        available,
      };
      if (exact) state.variantId = exact.id;
      if (value.linkedProductHandle !== undefined)
        state.linkedProductHandle = value.linkedProductHandle;
      return state;
    }),
  }));
}

/**
 * The selection of the first available variant, else of the first variant, else `{}`.
 * Only keys that are product options are copied.
 */
export function defaultSelection(product: Product): Selection {
  const variant = product.variants.find(isAvailable) ?? product.variants[0];
  const selection: Selection = {};
  if (!variant) return selection;
  for (const option of product.options) {
    const value = variant.selection[option.name];
    if (value !== undefined) selection[option.name] = value;
  }
  return selection;
}

/**
 * Read a selection from URL search params, e.g. `?Color=Red&Size=M`. Only `optionNames`
 * (exact case) are read; empty values are skipped.
 */
export function selectionFromParams(params: URLSearchParams, optionNames: string[]): Selection {
  const selection: Selection = {};
  for (const name of optionNames) {
    const value = params.get(name);
    if (value !== null && value !== "") selection[name] = value;
  }
  return selection;
}

/**
 * Write a selection into a copy of `base` (unrelated params are kept). When `optionNames`
 * is given it acts as an allowlist: only those keys are written, and option params missing
 * from `selection` are removed.
 */
export function selectionToParams(
  selection: Selection,
  base?: URLSearchParams,
  optionNames?: string[],
): URLSearchParams {
  const params = new URLSearchParams(base);
  const names = optionNames ?? Object.keys(selection);
  for (const name of names) {
    const value = Object.hasOwn(selection, name) ? selection[name] : undefined;
    if (value === undefined || value === "") params.delete(name);
    else params.set(name, value);
  }
  return params;
}
