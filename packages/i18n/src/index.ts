import { DEV } from "solid-js";
import type { JSX } from "@solidjs/web";

export type BaseRecordDict = { readonly [K: string | number]: unknown };
export type BaseArrayDict = readonly unknown[];
export type BaseDict = BaseRecordDict | BaseArrayDict;

const hasOwn = Object.prototype.hasOwnProperty;

const isDict = (value: unknown): value is BaseDict =>
  value != null &&
  ((value = Object.getPrototypeOf(value)), value === Array.prototype || value === Object.prototype);

const isRecordDict = (value: unknown): value is BaseRecordDict =>
  value != null && Object.getPrototypeOf(value) === Object.prototype;

type JoinPath<A, B> = A extends string | number
  ? B extends string | number
    ? `${A}.${B}`
    : A
  : B extends string | number
    ? B
    : "";

type UnionToIntersection<U> = (U extends any ? (k: U) => void : never) extends (k: infer I) => void
  ? I
  : never;

/**
 * Flatten a nested dictionary into a flat dictionary.
 *
 * @example
 * ```ts
 * type Dict = {
 *   a: {
 *     foo: string;
 *     b: { bar: number }
 *   }
 * }
 *
 * type FlatDict = Flatten<Dict>;
 *
 * type FlatDict = {
 *   a: {
 *     foo: string;
 *     b: { bar: number }
 *   },
 *   "a.foo": string;
 *   "a.b": { bar: number} ,
 *   "a.b.bar": number;
 * }
 * ```
 */
export type Flatten<T extends BaseDict, P = {}> = number extends T
  ? /* catch any */ BaseRecordDict
  : T extends (infer V)[]
    ? /* array */ { readonly [K in JoinPath<P, number>]?: V } & (V extends BaseDict
        ? Partial<Flatten<V, JoinPath<P, number>>>
        : {})
    : /* record */ UnionToIntersection<
        { [K in keyof T]: T[K] extends BaseDict ? Flatten<T[K], JoinPath<P, K>> : never }[keyof T]
      > & { readonly [K in keyof T as JoinPath<P, K>]: T[K] };

/** What to put before the keys at `path`. At the root there is nothing to put. */
const pathPrefix = (path: string) => (path && `${path}.`) as `${string}.`;

function visitDict(flatDict: Record<string, unknown>, dict: BaseDict, path: string): void {
  for (const [key, value] of Object.entries(dict)) {
    const keyPath = `${path}.${key}`;
    flatDict[keyPath] = value;
    isDict(value) && visitDict(flatDict, value, keyPath);
  }
}

/**
 * Flatten a nested dictionary into a flat dictionary.
 *
 * This way each nested property is available as a flat key.
 *
 * @example
 * ```ts
 * const dict = {
 *   a: {
 *     foo: "foo",
 *     b: { bar: 1 }
 *   }
 * }
 *
 * const flatDict = flatten(dict);
 *
 * flatDict === {
 *   a: {
 *     foo: "foo",
 *     b: { bar: 1 }
 *   },
 *   "a.foo": "foo",
 *   "a.b": { bar: 1 },
 *   "a.b.bar": 1,
 * }
 * ```
 */
export function flatten<T extends BaseDict>(dict: T): Flatten<T> {
  const flatDict: Record<string, unknown> = { ...dict };
  for (const [key, value] of Object.entries(dict)) {
    isDict(value) && visitDict(flatDict, value, key);
  }
  return flatDict as Flatten<T>;
}

export type Prefixed<T extends BaseRecordDict, P extends string> = {
  readonly [K in keyof T as `${P}.${K & (string | number)}`]: T[K];
};

/**
 * Prefix all *(own)* keys in the dictionary with the provided prefix.
 *
 * Useful for namespacing a dictionary when combining multiple dictionaries.
 *
 * @example
 * ```ts
 * const dict = {
 *   hello: "hello",
 *   goodbye: "goodbye",
 *   food: { meat: "meat" },
 * }
 *
 * const prefixedDict = prefix(dict, "greetings");
 *
 * prefixedDict === {
 *   "greetings.hello": "hello",
 *   "greetings.goodbye": "goodbye",
 *   "greetings.food": { meat: "meat" },
 * }
 * ```
 */
export const prefix: <T extends BaseRecordDict, P extends string>(
  dict: T,
  prefix: P,
) => Prefixed<T, P> = (dict: BaseRecordDict, prefix: string): any => {
  prefix += ".";
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(dict)) {
    result[prefix + key] = value;
  }
  return result;
};

export type BaseTemplateArgs = Record<string, unknown>;

/**
 * A string branded with arguments needed to resolve the template.
 */
export type Template<T extends BaseTemplateArgs> = string & { __template_args: T };

export type TemplateArgs<T extends Template<any>> = T extends Template<infer R> ? R : never;

/**
 * Identity function that returns the same string branded as {@link Template} with the arguments needed to resolve the template.
 *
 * @example
 * ```ts
 * const template = i18n.template<{ name: string }>("hello {{ name }}!");
 *
 * // same as
 * const template = "hello {{ name }}!" as Template<{ name: string }>;
 * ```
 */
export const template = <T extends BaseTemplateArgs>(source: string): Template<T> => source as any;

/**
 * Resolve a {@link Template} with the provided {@link TemplateArgs}.
 */
export type TemplateResolver<O = string> = <T extends string>(
  template: T,
  ...args: ResolveArgs<T, O>
) => O;

/**
 * Simple template resolver that replaces `{{ key }}` with the value of `args.key`.
 *
 * @example
 * ```ts
 * resolveTemplate("hello {{ name }}!", { name: "John" });
 * // => "hello John!"
 * ```
 */
export const resolveTemplate: TemplateResolver = (string: string, args?: BaseTemplateArgs) => {
  if (!args) return string;
  return string.replace(/\{\{([^{}]*)\}\}/g, (match, rawKey: string) => {
    const key = rawKey.trim();
    if (!hasOwn.call(args, key)) return match;
    const value = args[key];
    // Call functions, so that a signal accessor can be passed as a value.
    return String(typeof value === "function" ? value() : value);
  });
};

/**
 * Template resolver that does nothing. It's used as a fallback when no template resolver is provided.
 */
export const identityResolveTemplate = (v => v) as TemplateResolver;

/**
 * Template resolver that behaves like {@link resolveTemplate}, but also accepts JSX nodes as
 * argument values, e.g. to splice a link or other component into a translation.
 *
 * Returns a plain `string` when every substituted value is a string, exactly matching
 * {@link resolveTemplate}. Returns a `JSX.Element` as soon as any substituted value isn't a string.
 *
 * @example
 * ```tsx
 * const dict = {
 *   forMoreInfo: "For more information, {{ clickHere }}",
 * };
 *
 * const t = i18n.translator(() => dict, i18n.resolveRichTemplate);
 *
 * t("forMoreInfo", { clickHere: <a href="/info">click here</a> }); // => JSX.Element
 * t("forMoreInfo", { clickHere: "click here" }); // => "For more information, click here"
 * ```
 */
export const resolveRichTemplate: TemplateResolver<string | JSX.Element> = (
  string: string,
  args?: BaseTemplateArgs,
) => {
  if (!args) return string;

  const regex = /\{\{\s*(\w+)\s*\}\}/g;
  const parts: (string | JSX.Element)[] = [];
  let lastIndex = 0;
  let isRich = false;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(string))) {
    parts.push(string.slice(lastIndex, match.index));
    const value = args[match[1]!];
    if (value !== undefined && typeof value !== "string") isRich = true;
    parts.push(value === undefined ? match[0] : (value as string | JSX.Element));
    lastIndex = regex.lastIndex;
  }
  parts.push(string.slice(lastIndex));

  return isRich ? (parts as JSX.Element) : parts.join("");
};

export type RichTextTags = Record<string, (children: JSX.Element) => JSX.Element>;

const RICH_TEXT_OPEN_TAG_RE = /<(\w+)>/g;
const RICH_TEXT_CLOSE_TAG_RE = /<\/(\w+)>/g;

/**
 * Resolves `<tag>content</tag>` markup in an already-resolved translation string into JSX, by
 * calling the matching {@link tags} renderer with the tag's inner content.
 *
 * Meant to be composed with {@link translator}/{@link resolveTemplate} for `{{ }}` variable
 * substitution — resolve variables first, then pass the result through `richText` for tags.
 * Tags don't nest.
 *
 * There's no type-safety tying tag names to {@link tags} — a typo in either the dictionary or
 * the {@link tags} map can't be caught at compile time. To catch it at runtime instead, an
 * unmapped tag logs a dev-only warning and renders its contents as plain text; this check is
 * stripped from production builds.
 *
 * @example
 * ```tsx
 * const dict = {
 *   message: "Please refer to <guidelines>the guidelines</guidelines>",
 * };
 *
 * const t = i18n.translator(() => dict, i18n.resolveTemplate);
 *
 * i18n.richText(t("message"), {
 *   guidelines: text => <A href="/guidelines">{text}</A>,
 * });
 * ```
 */
export function richText(string: string, tags: RichTextTags): JSX.Element {
  const parts: JSX.Element[] = [];

  // Index every closing tag once, grouped by name. Opening tags are visited in increasing order, so
  // each name's cursor only ever moves forward and the whole pass is linear. A regex like
  // `<(\w+)>[\s\S]*?</\1>`, or an `indexOf` per opening tag, rescans the rest of the string for
  // every unclosed tag, which is quadratic on input like `<a><a><a>…` or `<a1><a2><a3>…`.
  const closers = new Map<string, { at: number[]; next: number }>();
  for (const m of string.matchAll(RICH_TEXT_CLOSE_TAG_RE)) {
    const name = m[1]!;
    const entry = closers.get(name);
    if (entry) entry.at.push(m.index!);
    else closers.set(name, { at: [m.index!], next: 0 });
  }

  const openTag = new RegExp(RICH_TEXT_OPEN_TAG_RE);
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = openTag.exec(string))) {
    const tag = match[1]!;
    const entry = closers.get(tag);
    if (!entry) continue;

    // First closer for this tag that starts after the opening tag.
    const innerStart = match.index + match[0].length;
    while (entry.next < entry.at.length && entry.at[entry.next]! < innerStart) entry.next++;
    if (entry.next === entry.at.length) continue;
    const closeStart = entry.at[entry.next]!;

    parts.push(string.slice(last, match.index));
    const inner = string.slice(innerStart, closeStart);

    const render = hasOwn.call(tags, tag) ? tags[tag] : undefined;
    if (render) {
      parts.push(render(inner));
    } else {
      if (DEV)
        // oxlint-disable-next-line no-console
        console.warn(
          `[@solid-primitives/i18n] richText: no renderer for tag "<${tag}>" was provided, rendering its contents as plain text.`,
        );
      parts.push(inner);
    }

    last = closeStart + tag.length + 3; // "</" + tag + ">"
    openTag.lastIndex = last;
  }
  parts.push(string.slice(last));

  return parts;
}

export type Resolved<T, O> = T extends (...args: any[]) => infer R ? R : T extends O ? O : T;

export type ResolveArgs<T, O> = T extends (...args: infer A) => any
  ? A
  : T extends Template<infer R>
    ? [args: R]
    : T extends O
      ? [args?: BaseTemplateArgs]
      : [];

export type Resolver<T, O> = (...args: ResolveArgs<T, O>) => Resolved<T, O>;
export type NullableResolver<T, O> = (...args: ResolveArgs<T, O>) => Resolved<T, O> | undefined;

export type Translator<T extends BaseRecordDict, O = string> = <K extends keyof T>(
  path: K,
  ...args: ResolveArgs<T[K], O>
) => Resolved<T[K], O>;

export type NullableTranslator<T extends BaseRecordDict, O = string> = <K extends keyof T>(
  path: K,
  ...args: ResolveArgs<T[K], O>
) => Resolved<T[K], O> | undefined;

/**
 * Called when a lookup finds the dictionary itself but not the requested {@link path} within it —
 * i.e. a genuinely missing translation, as opposed to the dictionary not being loaded yet.
 * Its return value is used as the translation result.
 *
 * Receives the same arguments that were passed to the translator after the path, so a handler can
 * resolve the path itself as a template — e.g. when using source text as keys, see {@link missingKeyAsTemplate}.
 */
export type MissingKeyHandler<O = string> = (path: string, ...args: any[]) => O | undefined;

/**
 * A {@link MissingKeyHandler} that returns the requested path itself, e.g. `"food.meat"`,
 * making missing translations visible in the UI instead of silently rendering blank.
 *
 * @example
 * ```ts
 * const t = i18n.translator(() => flatDict, i18n.resolveTemplate, i18n.missingKeyAsPath);
 * ```
 */
export const missingKeyAsPath: MissingKeyHandler<any> = path => path;

/**
 * Creates a {@link MissingKeyHandler} that resolves the requested path itself as a template with
 * the arguments passed to the translator.
 *
 * Useful when the source-language text is used as the key (`t("Hello {{ name }}!", { name })`):
 * the source text doubles as the fallback, so the source language needs no dictionary entries,
 * and other languages' dictionaries are keyed by that same text.
 *
 * @param resolveTemplate The template resolver to apply to the path. Usually the same one passed to {@link translator}.
 *
 * @example
 * ```ts
 * const de = { "Hello {{ name }}!": "Hallo {{ name }}!" };
 *
 * const t = i18n.translator(
 *   (): Record<string, string> => (locale() === "de" ? de : {}),
 *   i18n.resolveTemplate,
 *   i18n.missingKeyAsTemplate(i18n.resolveTemplate),
 * );
 *
 * t("Hello {{ name }}!", { name: "John" }); // => "Hello John!" (en), "Hallo John!" (de)
 * ```
 */
export const missingKeyAsTemplate =
  <O = string>(resolveTemplate: TemplateResolver<O>): MissingKeyHandler<O> =>
  (path, args?: BaseTemplateArgs) =>
    (resolveTemplate as (template: string, args?: BaseTemplateArgs) => O)(path, args);

/**
 * Create a translator function that will resolve the path in the dictionary and return the value.
 *
 * If the value is a function it will call it with the provided arguments.
 *
 * If the value is a string it will resolve the template using {@link resolveTemplate} with the provided arguments.
 *
 * If the dictionary exists but has no value at {@link path}, {@link onMissingKey} is called (if provided)
 * and its result is returned. By default (no {@link onMissingKey}), a missing key resolves to `undefined`,
 * same as when the dictionary itself isn't available yet.
 * Only the dictionary's own keys are looked up — inherited names like `"toString"` count as missing.
 *
 * Otherwise it will return the value as is.
 *
 * @param dict A function that returns the dictionary to use for translation. Will be called on each translation.
 * @param resolveTemplate A function that will resolve the template. Defaults to {@link identityResolveTemplate}.
 * @param onMissingKey Called with the requested path (and the translator's arguments) when the dictionary exists but has no value there.
 * Use {@link missingKeyAsPath} to fall back to the path itself, or provide a custom handler,
 * e.g. to log/report missing translations.
 *
 * @example
 * ```ts
 * const dict = {
 *   hello: "hello {{ name }}!",
 *   goodbye: (name: string) => `goodbye ${name}!`,
 *   food: {
 *     meat: "meat",
 *   }
 * }
 * const flatDict = i18n.flatten(dict);
 *
 * const t = i18n.translator(() => flatDict, i18n.resolveTemplate);
 *
 * t("hello", { name: "John" }) // => "hello John!"
 * t("goodbye", "John") // => "goodbye John!"
 * t("food.meat") // => "meat"
 * ```
 */
export function translator<T extends BaseRecordDict, O = string>(
  dict: () => T,
  resolveTemplate?: TemplateResolver<O>,
  onMissingKey?: MissingKeyHandler<O>,
): Translator<T, O>;
export function translator<T extends BaseRecordDict, O = string>(
  dict: () => T | undefined,
  resolveTemplate?: TemplateResolver<O>,
  onMissingKey?: MissingKeyHandler<O>,
): NullableTranslator<T, O>;
export function translator<T extends BaseRecordDict>(
  dict: () => T | undefined,
  resolveTemplate: TemplateResolver = identityResolveTemplate,
  onMissingKey?: MissingKeyHandler,
): any {
  return (path: string, ...args: any[]) => {
    const currentDict = dict();
    // Only own keys count: inherited names like "toString" or "constructor" are treated as
    // missing, since keys (especially source-text keys) can be arbitrary strings.
    const value =
      currentDict != null && hasOwn.call(currentDict, path) ? currentDict[path] : undefined;

    switch (typeof value) {
      case "function":
        return value(...args);
      case "string":
        return resolveTemplate(value, args[0]);
      case "undefined":
        return currentDict !== undefined && onMissingKey ? onMissingKey(path, ...args) : value;
      default:
        return value;
    }
  };
}

export type Scopes<T extends string> = {
  [K in T]: K extends `${infer S}.${infer R}` ? S | `${S}.${Scopes<R>}` : never;
}[T];

export type Scoped<T extends BaseRecordDict, S extends Scopes<keyof T & string>> = {
  readonly [K in keyof T as K extends `${S}.${infer R}` ? R : never]: T[K];
};

/**
 * Scopes the provided {@link Translator} to the given {@link scope}.
 *
 * @example
 * ```ts
 * const dict = {
 *   greetings: {
 *     hello: "hello {{ name }}!",
 *     hi: "hi {{ name }}!",
 *   },
 *   goodbye: (name: string) => `goodbye ${name}!`,
 * }
 * const flatDict = i18n.flatten(dict);
 *
 * const t = i18n.translator(() => flatDict, i18n.resolveTemplate);
 *
 * const greetings = i18n.scopedTranslator(t, "greetings");
 *
 * greetings("hello", { name: "John" }) // => "hello John!"
 * greetings("hi", { name: "John" }) // => "hi John!"
 * greetings("goodbye", "John") // => undefined
 * ```
 */
export function scopedTranslator<T extends BaseRecordDict, O, S extends Scopes<keyof T & string>>(
  translator: Translator<T, O>,
  scope: S,
): Translator<Scoped<T, S>, O>;
export function scopedTranslator<T extends BaseRecordDict, O, S extends Scopes<keyof T & string>>(
  translator: NullableTranslator<T, O>,
  scope: S,
): NullableTranslator<Scoped<T, S>, O>;
export function scopedTranslator<O>(
  translator: Translator<BaseRecordDict, O>,
  scope: string,
): Translator<Scoped<BaseRecordDict, never>, O> {
  return (path, ...args) => translator(`${pathPrefix(scope)}${path}`, ...args);
}

export type ChainedTranslator<T extends BaseRecordDict, O = string> = {
  readonly [K in keyof T]: T[K] extends BaseRecordDict
    ? ChainedTranslator<T[K], O>
    : Resolver<T[K], O>;
};

export type NullableChainedTranslator<T extends BaseRecordDict, O = string> = {
  readonly [K in keyof T]: T[K] extends BaseRecordDict
    ? NullableChainedTranslator<T[K], O>
    : NullableResolver<T[K], O>;
};

/**
 * Create an object-chained translator that will resolve the path in the dictionary and return the value.
 *
 * @param initDict The initial dictionary used for getting the structure of nested objects.
 * @param translate {@link Translator} function that will resolve the path in the dictionary and return the value.
 *
 * @example
 * ```ts
 * const dict = {
 *   greetings: {
 *     hello: "hello {{ name }}!",
 *     hi: "hi!",
 *   },
 *   goodbye: (name: string) => `goodbye ${name}!`,
 * }
 * const flatDict = i18n.flatten(dict);
 *
 * const t = i18n.translator(() => flatDict, i18n.resolveTemplate);
 *
 * const chained = i18n.chainedTranslator(dict, t);
 *
 * chained.greetings.hello({ name: "John" }) // => "hello John!"
 * chained.greetings.hi() // => "hi!"
 * chained.goodbye("John") // => "goodbye John!"
 * ```
 */
export function chainedTranslator<T extends BaseRecordDict, O>(
  initDict: T,
  translate: Translator<T, O>,
  path?: string,
): ChainedTranslator<T, O>;
export function chainedTranslator<T extends BaseRecordDict, O>(
  initDict: T,
  translate: NullableTranslator<T, O>,
  path?: string,
): NullableChainedTranslator<T, O>;
export function chainedTranslator<T extends BaseRecordDict, O>(
  initDict: T,
  translate: Translator<T, O>,
  path: string = "",
): any {
  return chain(initDict, translate, pathPrefix(path));
}

function chain<T extends BaseRecordDict, O>(
  dict: T,
  translate: Translator<T, O>,
  prefix: string,
): any {
  const result: any = { ...dict };

  for (const [key, value] of Object.entries(dict)) {
    const keyPath = prefix + key;

    result[key] = isRecordDict(value)
      ? chain(value, translate, `${keyPath}.`)
      : (...args: any[]) =>
          translate(
            keyPath,
            // @ts-expect-error
            ...args,
          );
  }

  return result;
}

/**
 * Create an object-chained translator *(implemented using a Proxy)* that will resolve the path in the dictionary and return the value.
 *
 * @param translate {@link Translator} function that will resolve the path in the dictionary and return the value.
 *
 * @example
 * ```ts
 * const dict = {
 *   greetings: {
 *     hello: "hello {{ name }}!",
 *     hi: "hi!",
 *   },
 *   goodbye: (name: string) => `goodbye ${name}!`,
 * }
 * const flatDict = i18n.flatten(dict);
 *
 * const t = i18n.translator(() => flatDict, i18n.resolveTemplate);
 *
 * const proxy = i18n.proxyTranslator(t);
 *
 * proxy.greetings.hello({ name: "John" }) // => "hello John!"
 * proxy.greetings.hi() // => "hi!"
 * proxy.goodbye("John") // => "goodbye John!"
 * ```
 */
export function proxyTranslator<T extends BaseRecordDict, O>(
  translate: Translator<T, O>,
  path?: string,
): ChainedTranslator<T, O>;
export function proxyTranslator<T extends BaseRecordDict, O>(
  translate: NullableTranslator<T, O>,
  path?: string,
): NullableChainedTranslator<T, O>;
export function proxyTranslator<T extends BaseRecordDict, O>(
  translate: Translator<T, O>,
  path: string = "",
): any {
  return new Proxy(translate.bind(void 0, path), new Traps(translate, pathPrefix(path)));
}

class Traps<O> {
  constructor(
    private readonly translate: Translator<BaseRecordDict, O>,
    private readonly prefix: string,
  ) {}

  private at(prop: string): any {
    const path = this.prefix + prop;
    return new Proxy(
      (this.translate as any).bind(void 0, path),
      new Traps(this.translate, `${path}.`),
    );
  }

  get(target: any, prop: PropertyKey): any {
    if (typeof prop !== "string") return Reflect.get(target, prop);
    return this.at(prop);
  }

  has(target: any, prop: PropertyKey): boolean {
    if (typeof prop !== "string") return Reflect.has(target, prop);
    return this.at(prop) !== undefined;
  }

  getOwnPropertyDescriptor(target: any, prop: PropertyKey): PropertyDescriptor | undefined {
    if (typeof prop !== "string") return Reflect.getOwnPropertyDescriptor(target, prop);
    return {
      enumerable: true,
      get: () => this.at(prop),
    };
  }
}
