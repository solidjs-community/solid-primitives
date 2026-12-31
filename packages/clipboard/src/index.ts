import { access, INTERNAL_OPTIONS, type MaybeAccessor } from "@solid-primitives/utils";
import { type Accessor, createEffect, createMemo, createSignal, onCleanup } from "solid-js";

import { isServer } from "@solidjs/web";

export type WriteClipboardOptions = {
  /**
   * Where to mount the temporary `<textarea>` used by the `execCommand` fallback.
   * Defaults to `document.body`. Pass an element inside a focus-trapped or modal
   * container (dialog, popover) so focusing the textarea stays inside it.
   */
  container?: HTMLElement;
};
export type ClipboardSetter = (
  data: string | ClipboardItem[],
  options?: WriteClipboardOptions,
) => Promise<void>;
export type NewClipboardItem = (
  type: string,
  data: string | Blob | PromiseLike<string | Blob>,
) => ClipboardItem;
export type HighlightModifier = (el: any) => void;
export type Highlighter = (start?: number, end?: number) => HighlightModifier;
export type CopyToClipboardOptions = {
  value?: any;
  setter?: ClipboardSetter;
  highlight?: HighlightModifier;
};

export type ClipboardResourceItem = {
  readonly type: string;
  readonly text: string | undefined;
  readonly blob: Blob;
};

/**
 * Copies text with the legacy `document.execCommand("copy")` API through a
 * temporary off-screen `<textarea>`. Restores the previously focused element.
 */
function execCommandCopy(text: string, container: HTMLElement | undefined): void {
  const previousFocus = document.activeElement as HTMLElement | null;

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";

  (container ?? document.body).appendChild(textarea);

  try {
    // Focus explicitly so `execCommand` behaves consistently (e.g. Safari), and
    // set the range too since `select()` alone doesn't select on iOS.
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    if (typeof document.execCommand !== "function" || !document.execCommand("copy")) {
      throw new Error("Copying to the clipboard failed.");
    }
  } finally {
    textarea.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

/**
 * Async write to the clipboard.
 *
 * When the async Clipboard API is unavailable (insecure `http:` pages, some
 * embedded webviews, older browsers), text is copied with the legacy
 * `document.execCommand("copy")` instead. `ClipboardItem` arrays have no
 * fallback and reject in that case.
 *
 * @param data - Data to write to the clipboard - either a string or ClipboardItem array.
 * @param options - `container`: where to mount the fallback's temporary textarea.
 */
export const writeClipboard: ClipboardSetter = async (data, options) => {
  if (isServer) return;
  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  if (typeof data === "string") {
    if (clipboard?.writeText) await clipboard.writeText(data);
    else execCommandCopy(data, options?.container);
    return;
  }
  if (!clipboard?.write) throw new Error("The async Clipboard API is not available.");
  await clipboard.write(data);
};

/**
 * Async read from the clipboard
 * @return Promise of ClipboardItem array
 */
export function readClipboard(): Promise<ClipboardItem[]> {
  if (isServer) return Promise.resolve([]);
  return navigator.clipboard.read();
}

/**
 * @deprecated Use `readClipboard`, `writeClipboard` and `newClipboardItem` instead.
 */
export const makeClipboard = (): [
  writeClipboard: ClipboardSetter,
  readClipboard: () => Promise<ClipboardItems | undefined>,
  newClipboardItem: NewClipboardItem,
] => {
  return [writeClipboard, readClipboard, newClipboardItem];
};

async function readClipboardItems(): Promise<ClipboardResourceItem[]> {
  try {
    const items = await readClipboard();
    if (!items.length) return [];
    return Promise.all(
      items.map(async item => {
        const type = item.types[item.types.length - 1]!;
        const blob = await item.getType(type);
        const text = blob.type === "text/plain" ? await blob.text() : undefined;
        return { type, blob, text };
      }),
    );
  } catch {
    return [];
  }
}

/**
 * Creates a reactive primitive for managing the clipboard.
 *
 * Returns an async `Accessor<ClipboardResourceItem[]>` backed by a Solid 2.0
 * async memo. The accessor starts with an empty array synchronously (no initial
 * suspension). After calling `refetch()`, it reads from the clipboard
 * asynchronously. During a pending read, the previous value remains visible
 * and `isPending(() => clipboard())` returns true.
 *
 * Wrap usage in a `<Loading>` boundary only if you need a fallback for the
 * initial page load (the accessor never suspends before the first refetch).
 *
 * @param data - Optional signal; when provided its value is written to the
 *   clipboard reactively on every change after the first (deferred by default).
 * @param deferInitial - When false, also writes the initial signal value on
 *   mount. Defaults to true (skip first write).
 *
 * @example
 * ```tsx
 * const [data, setData] = createSignal("Hello");
 * const [clipboard, refetch] = createClipboard(data);
 *
 * setData("World"); // writes "World" to clipboard
 * refetch();        // reads current clipboard into clipboard()
 *
 * return (
 *   <For each={clipboard()}>
 *     {item => <Match when={item.type === "text/plain"}>{item.text}</Match>}
 *   </For>
 * );
 * ```
 */
export const createClipboard = (
  data?: Accessor<string | ClipboardItem[]>,
  deferInitial?: boolean,
): [
  clipboardItems: Accessor<ClipboardResourceItem[]>,
  refetch: VoidFunction,
  write: ClipboardSetter,
] => {
  if (isServer) {
    return [() => [], () => void 0, async () => void 0];
  }

  // equals: false so that setTrigger() always triggers a re-run, even if
  // called multiple times with the same (undefined) value.
  const [trigger, setTrigger] = createSignal<undefined>(undefined, { equals: false });

  // Client-only nodes (the server stub creates none) are `transparent` so they take no
  // hydration id and don't shift the ids of elements rendered after the caller (#1181).
  // The memo's first evaluation returns [] synchronously, matching the server stub, so the
  // accessor reads the server's value while hydrating and never suspends on initial render.
  // Subsequent evaluations read the clipboard asynchronously.
  const clipboard = createMemo<ClipboardResourceItem[]>(
    prev => {
      trigger(); // track for manual refetch
      if (prev === undefined) return [];
      return readClipboardItems();
    },
    { transparent: true },
  );

  const refetch = () => setTrigger();

  navigator.clipboard.addEventListener("clipboardchange", refetch);
  onCleanup(() => navigator.clipboard.removeEventListener("clipboardchange", refetch));

  if (data) {
    // Skip the first effect run by default — writing to clipboard should be
    // triggered by explicit data changes, not by component mount.
    let skip = deferInitial !== false;
    createEffect(
      () => data(),
      value => {
        if (skip) {
          skip = false;
          return;
        }
        writeClipboard(value);
      },
      { transparent: true },
    );
  }

  return [clipboard, refetch, writeClipboard];
};

/**
 * A directive factory for writing to clipboard on click.
 *
 * Solid 2.0 replaced `use:directive` with `ref` directive factories.
 * Apply as: `<input ref={copyToClipboard()} />`
 *
 * On an `<input>` or `<textarea>`, captures the element's `value`.
 * On any other element, captures `innerHTML`.
 * Both can be overridden via `options.value`.
 *
 * @example
 * ```tsx
 * // Simplest form — copies input value on click
 * <input type="text" ref={copyToClipboard()} />
 *
 * // With explicit value
 * <button ref={copyToClipboard({ value: "copy me" })}>Copy</button>
 *
 * // With reactive options
 * <button ref={copyToClipboard(() => ({ value: text() }))}>Copy</button>
 * ```
 */
export const copyToClipboard = (
  options?: MaybeAccessor<CopyToClipboardOptions>,
): ((el: HTMLElement) => void) => {
  let _el: HTMLElement | undefined;

  const setValue = () => {
    if (!_el) return;
    const opts = access(options ?? ({} as CopyToClipboardOptions));
    let data = opts.value;
    if (!data && data !== "") {
      // @ts-expect-error — indexing with a computed key
      data = _el[["input", "textarea"].includes(_el.tagName.toLowerCase()) ? "value" : "innerHTML"];
    }
    const write = opts.setter ?? writeClipboard;
    if (opts.highlight) opts.highlight(_el);
    write(data);
  };

  onCleanup(() => _el?.removeEventListener("click", setValue));

  return (el: HTMLElement) => {
    _el = el;
    el.addEventListener("click", setValue);
  };
};

export type CopyStatus = "idle" | "copied" | "error";

export type CreateCopyToClipboardOptions = {
  /** Milliseconds until the status returns to `"idle"`. `0`/`Infinity` disables auto-reset. Default `2000`. */
  resetAfter?: number;
  /** Called after a successful write. */
  onCopied?: (data: string | ClipboardItem[]) => void;
  /** Called when the write rejects. */
  onError?: (error: unknown) => void;
  /**
   * Where to mount the temporary `<textarea>` when falling back to
   * `execCommand("copy")`. See `writeClipboard`. Defaults to `document.body`.
   */
  container?: MaybeAccessor<HTMLElement | undefined>;
};

export type CopyToClipboardReturn = {
  /** Writes to the clipboard. Resolves `true` on success, `false` on failure (never rejects). */
  copy: (data: string | ClipboardItem[]) => Promise<boolean>;
  status: Accessor<CopyStatus>;
  copied: Accessor<boolean>;
  error: Accessor<unknown>;
  /** Cancels the pending auto-reset and returns to `"idle"` immediately. */
  reset: VoidFunction;
};

/**
 * Copy-to-clipboard with a transient "copied" status, e.g. for a copy button.
 *
 * Re-copying restarts the reset timer; the timer is cleared on disposal and
 * results that arrive after disposal are ignored. On the server `copy`
 * resolves `false` and the status stays `"idle"`.
 *
 * @example
 * ```tsx
 * const { copy, copied } = createCopyToClipboard({ resetAfter: 1500 });
 * <button onClick={() => copy(code)}>{copied() ? "Copied!" : "Copy"}</button>
 * ```
 */
export function createCopyToClipboard(
  options: CreateCopyToClipboardOptions = {},
): CopyToClipboardReturn {
  if (isServer) {
    return {
      copy: async () => false,
      status: () => "idle",
      copied: () => false,
      error: () => undefined,
      reset: () => void 0,
    };
  }

  const [status, setStatus] = createSignal<CopyStatus>("idle", INTERNAL_OPTIONS);
  const [error, setError] = createSignal<unknown>(undefined, INTERNAL_OPTIONS);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let current = 0;

  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const reset = () => {
    current++;
    clearTimer();
    setStatus("idle");
    setError(undefined);
  };

  const scheduleReset = () => {
    const ms = options.resetAfter ?? 2000;
    if (!(ms > 0) || ms === Infinity) return;
    timer = setTimeout(() => {
      timer = undefined;
      setStatus("idle");
      setError(undefined);
    }, ms);
  };

  onCleanup(() => {
    disposed = true;
    current++;
    clearTimer();
  });

  const copy = async (data: string | ClipboardItem[]): Promise<boolean> => {
    const id = ++current;
    clearTimer();
    let failure: unknown;
    let ok = true;
    try {
      await writeClipboard(data, { container: access(options.container) });
    } catch (e) {
      ok = false;
      failure = e;
    }
    // Disposed, reset or superseded by a newer copy: report the result only.
    if (disposed || id !== current) return ok;
    if (ok) {
      setError(undefined);
      setStatus("copied");
    } else {
      setError(failure);
      setStatus("error");
    }
    scheduleReset();
    // User callbacks run last and are isolated so a throw can't break `copy`'s never-rejects contract.
    try {
      if (ok) options.onCopied?.(data);
      else options.onError?.(failure);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error(e);
    }
    return ok;
  };

  return { copy, status, copied: () => status() === "copied", error, reset };
}

/**
 * newClipboardItem is a wrapper method around creating new ClipboardItems.
 *
 * @param type - The MIME type of the item to create
 * @param data - Data to populate the item with
 * @returns Provides a ClipboardItem object
 */
export const newClipboardItem: NewClipboardItem = (type, data) =>
  new ClipboardItem({ [type]: data });

/**
 * @deprecated Use `newClipboardItem` instead.
 */
export const newItem: NewClipboardItem = newClipboardItem;

/**
 * A modifier that highlights/selects a range on an HTML element.
 */
export const element: Highlighter = (start: number = 0, end: number = 0) => {
  return (node: HTMLElement) => {
    const text = node.childNodes[0]!;
    const range = new Range();
    range.setStart(text, start);
    range.setEnd(text, end);
    const selection = document.getSelection();
    selection!.removeAllRanges();
    selection!.addRange(range);
  };
};

/**
 * A modifier that highlights/selects a range on an HTML input element.
 */
export const input: Highlighter = (start?: number, end?: number) => {
  return (node: HTMLInputElement) => {
    node.setSelectionRange(start || 0, end || node.value.length);
  };
};
