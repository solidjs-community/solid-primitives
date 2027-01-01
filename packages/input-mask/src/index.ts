export type Selection = [start: number, end: number];

export type InputMaskFn = (
  value: string,
  selection: Selection,
) => [value: string, selection: Selection];

export type InputMaskArray = (string | RegExp)[];

export type ReplaceArgs = [substring: string, ...args: any[]];

export type InputMaskRegex = [regex: RegExp, replacer: (...args: ReplaceArgs) => string];

export type InputMask = InputMaskFn | InputMaskArray | InputMaskRegex | string;

export const stringMaskRegExp: Record<string, RegExp> = {
  9: /\d/,
  0: /\d?/,
  a: /[a-z]/i,
  o: /[a-z]?/i,
  "*": /\w/,
  "?": /\w?/,
};

/** Convert a string mask to an array mask */
export const stringMaskToArray = (
  mask: string,
  regexps: typeof stringMaskRegExp = stringMaskRegExp,
): (RegExp | string)[] => [...mask].map(c => regexps[c] || c);

/** Get how far a caret moves when the match at the index is replaced */
const getCaretShift = (caret: number, index: number, match: string, replacement: string) => {
  const diff = replacement.length - match.length;
  if (caret > index + match.length) return diff;
  if (caret < index || !match) return 0;
  const pos = caret - index;
  // a prefix added to the match goes in front of a caret at index 0 or inside the match
  if (replacement.endsWith(match) && !replacement.startsWith(match)) {
    return caret === 0 || pos > 0 ? diff : 0;
  }
  // keep carets inside an unchanged prefix/suffix anchored and scale only the changed middle
  let prefix = 0;
  while (
    prefix < match.length &&
    prefix < replacement.length &&
    match[prefix] === replacement[prefix]
  ) {
    prefix++;
  }
  if (pos <= prefix) return 0;
  let suffix = 0;
  while (
    suffix < match.length - prefix &&
    suffix < replacement.length - prefix &&
    match[match.length - 1 - suffix] === replacement[replacement.length - 1 - suffix]
  ) {
    suffix++;
  }
  if (pos >= match.length - suffix) return diff;
  const oldMid = match.length - prefix - suffix;
  const newMid = replacement.length - prefix - suffix;
  return prefix + Math.round(((pos - prefix) * newMid) / oldMid) - pos;
};

/** Convert a regex mask to a mask function */
export const regexMaskToFn =
  (regex: RegExp, replacer: (...args: ReplaceArgs) => string): InputMaskFn =>
  (value: string, selection: Selection) => {
    const [start, end] = selection;
    return [
      value.replace(regex, (...args) => {
        const replacement = replacer(...args);
        // with named groups, the index is not the second last argument
        const index = args.find(arg => typeof arg === "number")!;
        selection[0] += getCaretShift(start, index, args[0], replacement);
        selection[1] += getCaretShift(end, index, args[0], replacement);
        return replacement;
      }),
      selection,
    ];
  };

/** Convert an array mask to a mask function */
export const maskArrayToFn =
  (maskArray: InputMaskArray): InputMaskFn =>
  (value: string, selection: Selection) => {
    let pos = 0;
    maskArray.forEach(maskItem => {
      if (value.length >= pos + 1) {
        if (typeof maskItem === "string") {
          const index = value.slice(pos).indexOf(maskItem);
          if (index !== 0) {
            value = value.slice(0, pos) + maskItem + value.slice(pos);
            selection[0] += ((selection[0] > pos) as unknown as number) * maskItem.length;
            selection[1] += ((selection[1] > pos) as unknown as number) * maskItem.length;
          }
          pos += maskItem.length;
          return;
        }
        const match = value.slice(pos).match(maskItem);
        if (!match || match.index === undefined) {
          value = value.slice(0, pos);
          return;
        } else if (match.index > 0) {
          value = value.slice(0, pos) + value.slice(pos + match.index);
          selection[0] -= ((selection[0] > pos) as unknown as number) * match.index;
          selection[1] -= ((selection[1] > pos) as unknown as number) * match.index;
        }
        pos += match[0].length;
      }
    });
    return [value.slice(0, pos), selection];
  };

/** Convert an array or string mask to a mask function */
export const anyMaskToFn = (mask: InputMask, regexps?: Record<string, RegExp>): InputMaskFn =>
  typeof mask === "function"
    ? mask
    : typeof mask[1] === "function" && mask[0] instanceof RegExp
      ? regexMaskToFn(mask[0], mask[1])
      : maskArrayToFn(
          Array.isArray(mask) ? (mask as InputMaskArray) : stringMaskToArray(mask, regexps),
        );

export interface EventLike {
  target: EventTarget | null;
  currentTarget: EventTarget | null;
}

/**
 * Create input mask handler
 * ```tsx
 * <input onInput={createInputMask("9999-99-99")} />
 * ```
 */
export const createInputMask = <
  MaskEvent extends EventLike = KeyboardEvent | InputEvent | ClipboardEvent,
>(
  mask: InputMask,
  regexps?: Record<string, RegExp>,
): ((ev: MaskEvent) => string) => {
  const maskFn = anyMaskToFn(mask, regexps);
  const handler = (ev: MaskEvent) => {
    const ref = (ev.currentTarget || ev.target) as HTMLInputElement | HTMLTextAreaElement;
    const [value, selection] = maskFn(ref.value, [
      ref.selectionStart ?? ref.value.length,
      ref.selectionEnd ?? ref.value.length,
    ]);
    ref.value = value;
    ref.setSelectionRange(...selection);
    return value;
  };
  return handler;
};

/**
 * Adds a data-attributes with value and remaining pattern to be used in ::before/::after
 * > Requires an extra empty element (e.g. label) directly before the input
 * ### CSS:
 * ```css
 * label[data-mask-value] {
 *
 * }
 * label[data-mask-value]::before {
 *   content: attr(data-mask-value);
 *   color: transparent;
 * }
 * label[data-mask-pattern]::after {
 *   content: attr(data-mask-pattern);
 *   opacity: 0.7;
 * }
 * ```
 *
 * ### JSX/TSX:
 * ```tsx
 * <div>
 *   <label></label>
 *   <input
 *     placeholder="YYYY-MM-DD"
 *     onInput={createMaskPattern(createInputMask("9999-99-99"), () => "YYYY-MM-DD")}
 *   />
 * </div>
 * ```
 */
export const createMaskPattern = <
  MaskEvent extends EventLike = KeyboardEvent | InputEvent | ClipboardEvent,
>(
  inputMask: (ev: MaskEvent) => string,
  pattern: (value?: string) => string,
): ((ev: MaskEvent) => string) => {
  const handler = (ev: MaskEvent) => {
    const value = inputMask(ev);
    const ref = (ev.currentTarget || ev.target) as HTMLInputElement | HTMLTextAreaElement;
    const prev = ref.previousElementSibling as HTMLElement;
    const fn = value === "" ? "removeAttribute" : "setAttribute";
    prev[fn]("data-mask-value", value);
    prev[fn]("data-mask-pattern", pattern(value).slice(value.length));
    return value;
  };
  return handler;
};
