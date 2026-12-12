<p>
  <img width="100%" src="https://assets.solidjs.com/banner?type=Primitives&background=tiles&project=Resize%20Observer&version=2.0" alt="Solid Primitives Resize Observer">
</p>

# @solid-primitives/resize-observer

[![size](https://img.shields.io/badge/size-1.84_kB-blue?style=for-the-badge)](https://bundlephobia.com/package/@solid-primitives/resize-observer)
[![size](https://img.shields.io/npm/v/@solid-primitives/resize-observer?style=for-the-badge)](https://www.npmjs.com/package/@solid-primitives/resize-observer)
[![stage](https://img.shields.io/endpoint?style=for-the-badge&url=https%3A%2F%2Fraw.githubusercontent.com%2Fsolidjs-community%2Fsolid-primitives%2Fmain%2Fassets%2Fbadges%2Fstage-3.json)](https://github.com/solidjs-community/solid-primitives#contribution-process)
[![tested with vitest](https://img.shields.io/badge/tested_with-vitest-6E9F18?style=for-the-badge&logo=vitest)](https://vitest.dev)

Reactive primitives for observing resizing of HTML elements.

- [`makeResizeObserver`](#makeresizeobserver) — Instantiate a new ResizeObserver that automatically get's disposed on cleanup.
- [`createResizeObserver`](#createresizeobserver) — Create resize observer instance, listening for changes to size of reactive element targets array.
- [`createVisualViewport`](#createvisualviewport) — Reactive visual viewport size, offsets and pinch-zoom scale.
- [`createWindowSize`](#createwindowsize) — Creates a reactive store-like object of current width and height dimensions of the browser window.
- [`createElementSize`](#createelementsize) — Creates a reactive store-like object of current width and height dimensions of html element.

## Installation

```bash
npm install @solid-primitives/resize-observer
# or
pnpm add @solid-primitives/resize-observer
# or
yarn add @solid-primitives/resize-observer
```

## `makeResizeObserver`

Instantiate a new ResizeObserver that automatically get's disposed on cleanup.

### How to use it

`makeResizeObserver` returns `observe` and `unobserve` functions for managing targets.

```ts
import { makeResizeObserver } from "@solid-primitives/resize-observer";

const { observe, unobserve } = makeResizeObserver(handleObserverCallback, { box: "content-box" });
observe(document.body);
observe(ref);

function handleObserverCallback(entries: ResizeObserverEntry[]) {
  for (const entry of entries) {
    console.log(entry.contentRect.width);
  }
}
```

#### Disposing

`makeResizeObserver` will dispose itself with it's parent reactive owner.

To dispose early, wrap the primitive with a [`createRoot`](https://www.solidjs.com/docs/latest/api#createroot).

```ts
const { dispose } = createRoot(dispose => {
  const { observe, unobserve } = makeResizeObserver(handleObserverCallback);
  return { dispose, observe, unobserve };
});
// dispose early
dispose();
```

## `createResizeObserver`

Create resize observer instance, listening for changes to size of reactive element targets array.

```tsx repl
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import { createResizeObserver } from "@solid-primitives/resize-observer";

function Demo() {
  const [el, setEl] = createSignal<HTMLDivElement>();
  const [size, setSize] = createSignal("");
  createResizeObserver(el, ({ width, height }) => setSize(`${width} x ${height}`));
  return (
    <>
      <div
        ref={setEl}
        style={{
          resize: "both",
          overflow: "auto",
          width: "200px",
          height: "100px",
          border: "1px solid",
        }}
      >
        Drag my corner
      </div>
      <p>size: {size()}</p>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

Disposes automatically itself with it's parent reactive owner.

### How to use it

```tsx
import { createSignal } from "solid-js";
import { createResizeObserver } from "@solid-primitives/resize-observer";

// a signal ref - the targets are read in an effect, which runs before the JSX
// assigns a plain `let` variable, so a non-reactive `let` would never be observed
const [el, setEl] = createSignal<HTMLDivElement>();

createResizeObserver(el, ({ width, height }, target) => {
  if (target === el()) console.log(width, height);
});

<div ref={setEl} />;
```

#### Reactive targets

The `targets` argument can be a reactive signal or top-level store array.

```ts
const [targets, setTargets] = createSignal([document.body]);
createResizeObserver(targets, ({ width, height }, el) => {});
// updating the signal will unobserve removed elements and observe added ones
setTargets(p => [...p, element]);

// createResizeObserver supports top-level store arrays too
const [targets, setTargets] = createStore([document.body]);
createResizeObserver(targets, ({ width, height }, el) => {});
setTargets(prev => [...prev, element]);
```

## `createVisualViewport`

Tracks `window.visualViewport`: size, offsets and pinch-zoom scale. Useful for on-screen keyboard avoidance and pinch-zoom aware overlays. Falls back to `window.innerWidth`/`innerHeight` (scale `1`, zero offsets) when the Visual Viewport API is unsupported.

```ts
// Type
// getVisualViewport(): VisualViewportState
// makeVisualViewportListener(cb: (state) => void, options?: { raf?: boolean }): VoidFunction
// createVisualViewport(options?: { raf?: boolean }): Readonly<VisualViewportState>
// useVisualViewport(): Readonly<VisualViewportState>   (singleton root)

// Example
import { createVisualViewport } from "@solid-primitives/resize-observer";

const vv = createVisualViewport({ raf: true });

// keyboard height estimate: layout viewport minus visual viewport
createEffect(
  () => window.innerHeight - vv.height - vv.offsetTop,
  inset => console.log("keyboard inset", inset),
);
vv.width;
vv.height;
vv.offsetTop;
vv.offsetLeft;
vv.pageTop;
vv.pageLeft;
vv.scale;
```

On the server (and during hydration) the values are `0` with `scale: 1`. They are read in the animation frame after hydration has finished, not inside `hydrate()`.

## `createWindowSize`

Creates a reactive store-like object of current width and height dimensions of the browser window.

```tsx repl
import { render } from "@solidjs/web";
import { createWindowSize } from "@solid-primitives/resize-observer";

function Demo() {
  const size = createWindowSize();
  return (
    <p>
      window: {size.width} x {size.height} (resize the window)
    </p>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

### How to use it

```ts
import { createWindowSize } from "@solid-primitives/resize-observer";

const size = createWindowSize();

createEffect(() => {
  size.width; // => number
  size.height; // => number
});
```

On the server and during hydration the values are `0`. They are read in the animation frame after hydration has finished, not inside `hydrate()`, so the read doesn't force a layout flush partway through hydration.

### `useWindowSize`

`useWindowSize` is a [singleton root](https://github.com/solidjs-community/solid-primitives/tree/main/packages/rootless#createSingletonRoot) primitive. It is providing the same reactive object as `createWindowSize`, but the object instance, signals and event-listeners are shared between dependents, making it more optimized to use in multiple places at once.

```ts
import { useWindowSize } from "@solid-primitives/resize-observer";

const size = useWindowSize();

createEffect(() => {
  size.width; // => number
  size.height; // => number
});
```

### Media Queries

**The `createWindowSize` isn't meant to be used for creating media queries.**

If you want a reactive interface for media-queries, please checkout [the media package](https://github.com/solidjs-community/solid-primitives/tree/main/packages/media#readme).

## `createElementSize`

Creates a reactive store-like object of current width/height and clientWidth/clientHeight dimensions of html element.

```tsx repl
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import { createElementSize } from "@solid-primitives/resize-observer";

function Demo() {
  const [el, setEl] = createSignal<HTMLTextAreaElement>();
  const size = createElementSize(el);
  return (
    <>
      <textarea ref={setEl}>Resize me</textarea>
      <p>
        width: {Math.round(size.width ?? 0)}, height: {Math.round(size.height ?? 0)}
      </p>
      <p>
        clientWidth: {size.clientWidth}, clientHeight: {size.clientHeight}
      </p>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

It uses `ResizeObserver` under the hood—to observe when the element size changes. `width`/`height` come from `getBoundingClientRect` (border-box, affected by CSS transforms); `clientWidth`/`clientHeight` come from the element's `clientWidth`/`clientHeight` properties (padding-box, excludes border/scrollbar, unaffected by CSS transforms).

### How to use it

`createElementSize` needs to be provided a target. It can be an HTML element, or a reactive signal returning one. Target also takes falsy values to disable tracking.

```tsx
import { createElementSize } from "@solid-primitives/resize-observer";

const size = createElementSize(document.body);
createEffect(() => {
  size.width; // => number
  size.height; // => number
  size.clientWidth; // => number
  size.clientHeight; // => number
});

// reactive target

const [target, setTarget] = createSignal<HTMLElement>();

const size = createElementSize(target);
createEffect(() => {
  size.width; // => number | null
  size.height; // => number | null
  size.clientWidth; // => number | null
  size.clientHeight; // => number | null
});

<div ref={setTarget} />;
```

On the server and during hydration the values are `null`. After hydration, the first size comes from the ResizeObserver's first delivery, which runs after layout, so measuring doesn't force a layout flush partway through hydration. In a client-only render, and whenever the target changes later, the element is measured immediately.

## Changelog

See [CHANGELOG.md](./CHANGELOG.md)

## Contributors

Thanks to Moshe Udimar for this contribution!
