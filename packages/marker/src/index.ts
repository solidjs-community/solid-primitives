import {
  type Accessor,
  createRoot,
  createSignal,
  getOwner,
  onCleanup,
  runWithOwner,
} from "solid-js";

// Matches any single character, and captures the ones to keep: `\w` only knows ASCII, so these are
// the word characters of all languages. Marks (accents, vowel signs) and zero-width joiners belong
// to the letter before them, and are parts of emoji otherwise.
const SANITIZE_REGEX = /(\p{L}[\p{M}\p{Join_Control}]*|[\p{N}_\s])|[^]/gu,
  SPLIT_WORDS_REGEX = /\s+/,
  NEVER_REGEX = /.^/;

/**
 * Creates a regex from a search string. This regex can be used to match any of the words in the search string.
 *
 * @param search The search string to create a regex from.
 * @returns A regex that matches any of the words in the search string.
 */
export function makeSearchRegex(search: string): RegExp {
  // sanitize search string (trim and remove non-word characters)
  search = search.replace(SANITIZE_REGEX, "$1").trim();
  if (!search) return NEVER_REGEX;
  // the same letter can be one character or a letter and a mark, so look for both
  const words = search
    .split(SPLIT_WORDS_REGEX)
    .flatMap(word => [word, word.normalize("NFC"), word.normalize("NFD")]);
  // join words `|` to match any of them
  return new RegExp([...new Set(words)].join("|"), "giu");
}

const disposeAll = (list: { dispose: VoidFunction }[]) => {
  for (const item of list) item.dispose();
};

/**
 * Creates a function for marking parts of a string that match a regex. Each match will be mapped by {@link mapMatch} and returned as an array of strings and mapped values.
 *
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/marker#createMarker
 *
 * @param mapMatch A callback for mapping the matched string to a value to be added to the returned array.
 * @param options Options for the marker.
 * - `cacheSize` The maximum number of elements to cache for reuse. Defaults to 100.
 *
 * @returns A function that takes a string input and a regex to match the input, and returns an array of strings and mapped values.
 *
 * @example
 * ```tsx
 * const highlight = createMarker((text) => <mark>{text()}</mark>);
 *
 * <p>
 *   {highlight("Hello world!", /\w+/g)} // => <mark>Hello</mark> <mark>world</mark>!
 * </p>
 * ```
 */
export function createMarker<T>(
  mapMatch: (match: Accessor<string>) => T,
  options?: { cacheSize?: number },
): (string: string, regex: RegExp) => (string | T)[] {
  const { cacheSize = 100 } = options ?? {},
    toReuse: { el: T; set(test: string): void; dispose(): void }[] = [],
    // Per-match roots are created under this scope rather than the caller's owner, so they survive
    // the caller's re-runs and can be reused. It is a root of its own, made now: running them
    // under an ancestor of the caller (the creation owner) would number their hydration ids by
    // when `highlight` runs, which differs between the server and the client. Under a dedicated
    // scope they take its ids in call order, the same on both sides, so the marks hydrate (#1181).
    // The scope is disposed with the creation owner.
    scope = createRoot(() => getOwner()),
    limitCache = () =>
      toReuse.length > cacheSize && disposeAll(toReuse.splice(0, toReuse.length - cacheSize));

  onCleanup(() => {
    disposeAll(toReuse);
    toReuse.length = 0;
  });

  return (string, regex) => {
    let match = regex.exec(string),
      lastIndex = 0,
      reuseIndex = 0;

    // fast path for no matches and empty regex
    if (!match || !match[0]) return [string];

    const parts: (string | T)[] = [],
      reusableList: typeof toReuse = [];

    do {
      const matchText = match[0];
      let reusable = toReuse[reuseIndex];
      if (reusable) {
        reuseIndex++;
        reusable.set(matchText);
      } else {
        // In Solid 2.0 createRoot's second param changed from `owner` to `options`.
        // runWithOwner parents the new root to the marker's scope.
        runWithOwner(scope, () => {
          createRoot(dispose => {
            // ownedWrite: true so set() can be called from reactive contexts
            // (createRoot callbacks, component bodies, effect compute phases).
            const [text, set] = createSignal(matchText, { ownedWrite: true });
            reusable = { el: mapMatch(text), set, dispose };
          });
        });
      }
      lastIndex !== match.index && parts.push(string.slice(lastIndex, match.index));
      parts.push(reusable!.el);
      reusableList.push(reusable!);
      lastIndex = match.index + matchText.length;
    } while ((match = regex.exec(string)));

    toReuse.splice(0, reuseIndex);
    parts.push(string.slice(lastIndex));

    onCleanup(() => {
      toReuse.push.apply(toReuse, reusableList);
      setTimeout(limitCache);
    });

    return parts;
  };
}
