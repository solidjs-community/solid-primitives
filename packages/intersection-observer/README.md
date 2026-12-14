<p>
  <img width="100%" src="https://assets.solidjs.com/banner?type=Primitives&background=tiles&project=Intersection%20Observer&version=2.0" alt="Solid Primitives Intersection Observer">
</p>

# @solid-primitives/intersection-observer

[![size](https://img.shields.io/badge/size-1.74_kB-blue?style=for-the-badge)](https://bundlephobia.com/package/@solid-primitives/intersection-observer)
[![size](https://img.shields.io/npm/v/@solid-primitives/intersection-observer?style=for-the-badge)](https://www.npmjs.com/package/@solid-primitives/intersection-observer)
[![stage](https://img.shields.io/endpoint?style=for-the-badge&url=https%3A%2F%2Fraw.githubusercontent.com%2Fsolidjs-community%2Fsolid-primitives%2Fmain%2Fassets%2Fbadges%2Fstage-3.json)](https://github.com/solidjs-community/solid-primitives#contribution-process)
[![tested with vitest](https://img.shields.io/badge/tested_with-vitest-6E9F18?style=for-the-badge&logo=vitest)](https://vitest.dev)

A range of IntersectionObserver API utilities great for different types of use cases:

- [`makeIntersectionObserver`](#makeintersectionobserver) - A non-reactive, imperative wrapper around the IntersectionObserver API.
- [`createIntersectionObserver`](#createintersectionobserver) - A reactive observer primitive.
- [`createViewportObserver`](#createviewportobserver) - More advanced tracker that creates a store of element signals.
- [`createVisibilityObserver`](#createvisibilityobserver) - Basic visibility observer using a signal.

## Installation

```bash
npm install @solid-primitives/intersection-observer
# or
pnpm add @solid-primitives/intersection-observer
# or
yarn add @solid-primitives/intersection-observer
```

## `makeIntersectionObserver`

A non-reactive, imperative wrapper around the native IntersectionObserver API. Useful when you need full manual control over observation lifecycle without integrating into a Solid reactive scope.

```ts
import { makeIntersectionObserver } from "@solid-primitives/intersection-observer";

const { add, remove, start, stop, reset, instance } = makeIntersectionObserver(
  [el1, el2],
  entries => {
    entries.forEach(e => console.log(e.isIntersecting));
  },
  { threshold: 0.5 },
);

add(el3);
remove(el1);
stop(); // disconnects the observer
```

### Definition

```ts
function makeIntersectionObserver(
  elements: Element[],
  onChange: IntersectionObserverCallback,
  options?: IntersectionObserverInit,
): {
  add: (el: Element) => void;
  remove: (el: Element) => void;
  start: () => void;
  reset: () => void;
  stop: () => void;
  instance: IntersectionObserver;
};
```

## `createIntersectionObserver`

```tsx repl
import { render } from "@solidjs/web";
import { createSignal, For } from "solid-js";
import { createIntersectionObserver } from "@solid-primitives/intersection-observer";

function Demo() {
  const [targets, setTargets] = createSignal<Element[]>([]);
  const [entries] = createIntersectionObserver(targets, { threshold: 0.5 });
  const visible = () =>
    entries.filter(e => e.isIntersecting).map(e => (e.target as HTMLElement).dataset.n);
  return (
    <>
      <p style={{ position: "sticky", top: 0, background: "white" }}>
        Visible: {visible().join(", ") || "none"} (scroll the boxes)
      </p>
      <For each={[1, 2, 3, 4, 5, 6]}>
        {n => (
          <div
            ref={el => setTargets(prev => [...prev, el])}
            data-n={n}
            style={{ height: "150px", border: "1px solid gray", margin: "8px 0" }}
          >
            Box {n}
          </div>
        )}
      </For>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

Returns a tuple of:

- A **store array** of `IntersectionObserverEntry` objects — one slot per element, updated in place when that element's intersection state changes. Reading `entries[i].isIntersecting` only re-runs the computation that reads slot `i`.
- **`isVisible(el)`** — a pending-aware helper that throws `NotReadyError` until the first observation fires for that element, then returns `entry.isIntersecting` reactively. Integrates with `<Loading>` for a natural loading fallback. On the server it returns `false`, and while hydrating (until hydration settles, streamed `<Loading>` boundaries included) it returns `false` on the client too, even for elements already observed, so the client renders what the server did. An element read during hydration then keeps returning `false`, to any reader, until it is first observed; elements first read after hydration throw as usual.

```tsx
import { createIntersectionObserver } from "@solid-primitives/intersection-observer";

const [targets, setTargets] = createSignal<Element[]>([]);

const [entries, isVisible] = createIntersectionObserver(targets, { threshold: 0.5 });

// entries — reactive store, fine-grained per-element tracking:
createEffect(() => {
  entries.forEach(e => console.log(e.isIntersecting));
});

// isVisible — integrates with <Loading> for pending state:
<Loading fallback={<p>Checking…</p>}>
  <Show when={isVisible(el)}><p>Visible!</p></Show>
</Loading>

<div ref={el => setTargets(p => [...p, el])} />;
```

`options` may be a reactive accessor — if the options object changes, the observer is disconnected and recreated with the new options, and all currently tracked elements are re-observed.

### Definition

```ts
function createIntersectionObserver(
  elements: Accessor<Element[]>,
  options?: MaybeAccessor<IntersectionObserverInit>,
): readonly [entries: readonly IntersectionObserverEntry[], isVisible: (el: Element) => boolean];
```

## `createViewportObserver`

```tsx repl
import { render } from "@solidjs/web";
import { createSignal, For } from "solid-js";
import { createViewportObserver } from "@solid-primitives/intersection-observer";

function Demo() {
  const [visible, setVisible] = createSignal<number[]>([]);
  const [add] = createViewportObserver({ threshold: 0.5 });
  return (
    <>
      <p style={{ position: "sticky", top: 0, background: "white" }}>
        Visible: {visible().join(", ") || "none"} (scroll the boxes)
      </p>
      <For each={[1, 2, 3, 4, 5, 6]}>
        {n => (
          <div
            ref={add(e => {
              setVisible(v =>
                e.isIntersecting ? [...v, n].sort((a, b) => a - b) : v.filter(x => x !== n),
              );
            })}
            style={{ height: "150px", border: "1px solid gray", margin: "8px 0" }}
          >
            Box {n}
          </div>
        )}
      </For>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

This primitive comes with a number of flexible options. You can specify a callback at the root with an array of elements or individual callbacks for individual elements.

The `add` function has two forms:

- `add(el, callback)` — imperative: register an element with its callback directly.
- `add(callback)` — curried ref form: returns a `(el) => void` ref callback for use as `ref={add(e => ...)}` in JSX.

```tsx
import { createViewportObserver } from '@solid-primitives/intersection-observer';

// Basic usage:
const [add, { remove, start, stop, instance }] = createViewportObserver(els, e => {...});
add(el, e => console.log(e.isIntersecting));

// Ref usage (replaces old use: directive):
const [add] = createViewportObserver();
<div ref={add(e => console.log(e.isIntersecting))}></div>
```

### Definition

```ts
function createViewportObserver(
  elements: MaybeAccessor<Element[]>,
  callback: EntryCallback,
  options?: IntersectionObserverInit,
): CreateViewportObserverReturnValue;
function createViewportObserver(
  initial: MaybeAccessor<[Element, EntryCallback][]>,
  options?: IntersectionObserverInit,
): CreateViewportObserverReturnValue;
function createViewportObserver(
  options?: IntersectionObserverInit,
): CreateViewportObserverReturnValue;
```

## `createVisibilityObserver`

Creates a reactive signal that changes when a single element's visibility changes. Takes the element to observe directly — the previous curried factory pattern has been removed.

```tsx repl
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import { createVisibilityObserver } from "@solid-primitives/intersection-observer";

function Demo() {
  const [el, setEl] = createSignal<HTMLDivElement>();
  const visible = createVisibilityObserver(el, { threshold: 0.5, initialValue: false });
  return (
    <>
      <p style={{ position: "sticky", top: 0, background: "white" }}>
        Target is {visible() ? "visible" : "hidden"}
      </p>
      <div style={{ height: "120vh" }}>Scroll down…</div>
      <div ref={setEl} style={{ height: "100px", background: visible() ? "lightgreen" : "salmon" }}>
        Target
      </div>
      <div style={{ height: "120vh" }} />
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

The element may be a reactive accessor (`() => el`) or a plain DOM element. Passing a falsy accessor value removes the element from the observer.

When `initialValue` is omitted, `visible()` throws `NotReadyError` until the first `IntersectionObserver` callback fires — integrating naturally with `<Loading>` for a loading fallback. On the server it reads `false` instead, and so does every read while hydrating. If it was read during hydration, it keeps returning `false`, to any reader, until the first observation:

```tsx
import { createVisibilityObserver } from "@solid-primitives/intersection-observer";

let el: HTMLDivElement | undefined;

const visible = createVisibilityObserver(() => el, { threshold: 0.8 });

// Pending until first IO fires — shows fallback in the meantime:
<Loading fallback={<p>Checking…</p>}>
  <Show when={visible()} fallback={<p>Hidden</p>}>
    <p>Visible!</p>
  </Show>
</Loading>;
```

Provide `initialValue` to opt out of the pending state and start with a known value:

```tsx
const visible = createVisibilityObserver(() => el, { initialValue: false });
// visible() === false immediately, no pending state
<div>{visible() ? "Visible" : "Hidden"}</div>;
```

Options accepted in addition to `IntersectionObserverInit`:

- `initialValue` — Opt-in initial value (also the server's value); when omitted, `visible()` throws `NotReadyError` until the first observation (it reads the server's value, `initialValue ?? false`, while hydrating).

### Setter callback

`createVisibilityObserver` accepts an optional setter callback as the third argument. It is called when the element's intersection changes and should return a boolean indicating whether the element is visible.

```ts
let el: HTMLDivElement | undefined;

const visible = createVisibilityObserver(
  () => el,
  { threshold: 0.8 },
  entry => {
    // do some calculations on the intersection entry
    return entry.isIntersecting;
  },
);
```

**Exported modifiers**

#### `withOccurrence`

Provides information about element occurrence in the viewport — `"Entering"`, `"Leaving"`, `"Inside"` or `"Outside"`.

```tsx
import { createVisibilityObserver, withOccurrence } from "@solid-primitives/intersection-observer";

let el: HTMLDivElement | undefined;

const visible = createVisibilityObserver(
  () => el,
  { threshold: 0.8 },
  withOccurrence((entry, { occurrence }) => {
    console.log(occurrence); // => "Entering" | "Leaving" | "Inside" | "Outside"
    return entry.isIntersecting;
  }),
);
```

#### `withDirection`

Provides information about element direction on the screen — `"Left"`, `"Right"`, `"Top"`, `"Bottom"` or `"None"`.

```ts
import { createVisibilityObserver, withDirection } from "@solid-primitives/intersection-observer";

let el: HTMLDivElement | undefined;

const visible = createVisibilityObserver(
  () => el,
  { threshold: 0.8 },
  withDirection((entry, { directionY, directionX, visible }) => {
    if (!entry.isIntersecting && directionY === "Top" && visible) {
      return true;
    }
    return entry.isIntersecting;
  }),
);
```

### Definition

```ts
function createVisibilityObserver(
  element: Accessor<Element | FalsyValue> | Element,
  options?: IntersectionObserverInit & { initialValue?: boolean },
  setter?: MaybeAccessor<VisibilitySetter>,
): Accessor<boolean>;
```

## Changelog

See [CHANGELOG.md](./CHANGELOG.md)
