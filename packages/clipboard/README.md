<p>
  <img width="100%" src="https://assets.solidjs.com/banner?type=Primitives&background=tiles&project=Clipboard&version=2.0" alt="Solid Primitives Clipboard">
</p>

# @solid-primitives/clipboard

[![size](https://img.shields.io/badge/size-1.55_kB-blue?style=for-the-badge)](https://bundlephobia.com/package/@solid-primitives/clipboard)
[![size](https://img.shields.io/npm/v/@solid-primitives/clipboard?style=for-the-badge)](https://www.npmjs.com/package/@solid-primitives/clipboard)
[![stage](https://img.shields.io/endpoint?style=for-the-badge&url=https%3A%2F%2Fraw.githubusercontent.com%2Fsolidjs-community%2Fsolid-primitives%2Fmain%2Fassets%2Fbadges%2Fstage-3.json)](https://github.com/solidjs-community/solid-primitives#contribution-process)
[![tested with vitest](https://img.shields.io/badge/tested_with-vitest-6E9F18?style=for-the-badge&logo=vitest)](https://vitest.dev)

Primitives for reading and writing to the [Clipboard API](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_API).

- [`readClipboard`](#readclipboard) - One-shot async read of clipboard items.
- [`writeClipboard`](#writeclipboard) - One-shot async write to the clipboard.
- [`createClipboard`](#createclipboard) - Reactive clipboard backed by an async memo. Reads on demand, writes reactively from a signal.
- [`createCopyToClipboard`](#createcopytoclipboard) - Copy with a transient `copied` status that auto-resets, ideal for copy buttons.
- [`copyToClipboard`](#copytoclipboard) - `ref` directive factory that copies an element's value to clipboard on click.

## Installation

```bash
npm install @solid-primitives/clipboard
# or
yarn add @solid-primitives/clipboard
# or
pnpm add @solid-primitives/clipboard
```

## `readClipboard`

One-shot async read that returns a `Promise<ClipboardItem[]>`.

```ts
import { readClipboard } from "@solid-primitives/clipboard";

const items = await readClipboard();
```

## `writeClipboard`

One-shot async write. Accepts a string or `ClipboardItem[]`.

When the async Clipboard API isn't available (plain `http:` pages, some embedded webviews, older browsers), strings are copied with the legacy `document.execCommand("copy")` through a temporary off-screen `<textarea>`, and focus returns to the element that had it. `ClipboardItem[]` has no fallback and rejects in that case. A `writeText` rejection (for example a denied permission) is passed through as-is, without falling back.

The textarea is mounted in `document.body` by default. Inside a focus-trapped or modal container such as a dialog, pass `container` so the briefly focused textarea stays inside it:

```ts
await writeClipboard(text, { container: dialogElement });
```

```tsx repl
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import { writeClipboard } from "@solid-primitives/clipboard";

function Demo() {
  const [text, setText] = createSignal("Hello World");
  const [status, setStatus] = createSignal("");
  const copy = () =>
    writeClipboard(text()).then(
      () => setStatus(`Copied "${text()}"`),
      (e: Error) => setStatus(`Failed: ${e.message}`),
    );
  return (
    <>
      <input value={text()} onInput={e => setText(e.currentTarget.value)} />
      <button onClick={copy}>Copy</button>
      <p>{status()}</p>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

```ts
import { writeClipboard } from "@solid-primitives/clipboard";

await writeClipboard("Hello World");

await writeClipboard([
  new ClipboardItem({
    "text/plain": new Blob(["Hello World"], { type: "text/plain" }),
  }),
]);
```

## `createClipboard`

Reactive primitive backed by a Solid 2.0 async memo.

```ts
const [clipboard, refetch, write] = createClipboard(optionalSignal?, deferInitial?);
```

- `clipboard()` — `Accessor<ClipboardResourceItem[]>`. Starts as `[]` synchronously (no initial suspension). After `refetch()`, resolves asynchronously; the previous value stays visible while pending.
- `refetch()` — trigger a fresh clipboard read.
- `write` — same as `writeClipboard`.

Automatically calls `refetch()` on the native `clipboardchange` event.

When an optional data signal is passed, its value is written to the clipboard on every change. The initial write is deferred by default (`deferInitial` defaults to `true`).

```tsx
import { createSignal } from "solid-js";
import { createClipboard } from "@solid-primitives/clipboard";

const [data, setData] = createSignal("Hello");
const [clipboard, refetch] = createClipboard(data);

setData("World"); // writes "World" to clipboard

refetch(); // reads clipboard into clipboard()

return (
  <For each={clipboard()}>
    {item => (
      <Switch>
        <Match when={item.type === "text/plain"}>{item.text}</Match>
        <Match when={item.type === "image/png"}>
          <img src={URL.createObjectURL(item.blob)} />
        </Match>
      </Switch>
    )}
  </For>
);
```

No `<Suspense>` needed — `clipboard()` never suspends before the first `refetch()`. If you want a loading indicator during a read, use `isPending`:

```tsx
import { isPending } from "solid-js";

<p>{isPending(() => clipboard()) ? "Reading…" : `${clipboard().length} items`}</p>;
```

## `createCopyToClipboard`

Writes to the clipboard and tracks a short-lived status (`"idle"`, `"copied"`, `"error"`) that returns to `"idle"` after `resetAfter` milliseconds. Copying again restarts the timer, the timer is cleared on disposal, and results arriving after disposal are ignored. On the server `copy` resolves `false` and the status stays `"idle"`.

```ts
// Type
function createCopyToClipboard(options?: {
  resetAfter?: number; // default 2000; 0 or Infinity disables auto-reset
  onCopied?: (data: string | ClipboardItem[]) => void;
  onError?: (error: unknown) => void;
  container?: MaybeAccessor<HTMLElement | undefined>; // where the execCommand fallback mounts its textarea
}): {
  copy: (data: string | ClipboardItem[]) => Promise<boolean>; // never rejects
  status: Accessor<"idle" | "copied" | "error">;
  copied: Accessor<boolean>;
  error: Accessor<unknown>;
  reset: VoidFunction;
};

// Example: a copy button
import { createCopyToClipboard } from "@solid-primitives/clipboard";

function CopyButton(props: { text: string }) {
  const { copy, copied, status } = createCopyToClipboard({ resetAfter: 1500 });
  return (
    <button onClick={() => copy(props.text)} disabled={copied()}>
      {status() === "copied" ? "Copied!" : status() === "error" ? "Failed" : "Copy"}
    </button>
  );
}
```

## `copyToClipboard`

A `ref` directive factory that writes an element's value to clipboard on click. On `<input>`/`<textarea>` elements it captures `.value`; on any other element it captures `.innerHTML`. Both can be overridden via `options.value`.

```tsx repl
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import {
  copyToClipboard,
  input as inputHighlighter,
  writeClipboard,
  type ClipboardSetter,
} from "@solid-primitives/clipboard";

function Demo() {
  const [status, setStatus] = createSignal("");
  const setter: ClipboardSetter = async data => {
    try {
      await writeClipboard(data);
      setStatus(typeof data === "string" ? `Copied "${data}"` : "Copied clipboard items");
    } catch (e) {
      setStatus(`Failed: ${(e as Error).message}`);
    }
  };
  return (
    <>
      <input
        value="Click me to copy"
        readonly
        ref={copyToClipboard({ highlight: inputHighlighter(), setter })}
      />
      <button ref={copyToClipboard({ value: "Hello from a button!", setter })}>
        Copy greeting
      </button>
      <p>{status()}</p>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

```tsx
import { copyToClipboard } from "@solid-primitives/clipboard";

// Copies input value on click
<input type="text" ref={copyToClipboard()} />

// With explicit value
<button ref={copyToClipboard({ value: "copy me" })}>Copy</button>

// With reactive options
<button ref={copyToClipboard(() => ({ value: text() }))}>Copy</button>
```

### Highlighters / range selection

```tsx
import { copyToClipboard, input, element } from "@solid-primitives/clipboard";

<input type="text" ref={copyToClipboard({ highlight: input() })} />
<div ref={copyToClipboard({ highlight: element(5, 10) })} />
```

## `newClipboardItem`

Helper for creating `ClipboardItem` objects. `newItem` is a deprecated alias.

```ts
import { newClipboardItem } from "@solid-primitives/clipboard";

writeClipboard([newClipboardItem("image/png", await image.blob())]);
```

## Changelog

See [CHANGELOG.md](./CHANGELOG.md)
