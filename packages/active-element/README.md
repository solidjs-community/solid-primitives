<p>
  <img width="100%" src="https://assets.solidjs.com/banner?type=Primitives&background=tiles&project=Active%20Element&version=2.0" alt="Solid Primitives Active Element">
</p>

# @solid-primitives/active-element

[![size](https://img.shields.io/badge/size-779_B-blue?style=for-the-badge)](https://bundlephobia.com/package/@solid-primitives/active-element)
[![size](https://img.shields.io/npm/v/@solid-primitives/active-element?style=for-the-badge)](https://www.npmjs.com/package/@solid-primitives/active-element)
[![stage](https://img.shields.io/endpoint?style=for-the-badge&url=https%3A%2F%2Fraw.githubusercontent.com%2Fsolidjs-community%2Fsolid-primitives%2Fmain%2Fassets%2Fbadges%2Fstage-3.json)](https://github.com/solidjs-community/solid-primitives#contribution-process)
[![tested with vitest](https://img.shields.io/badge/tested_with-vitest-6E9F18?style=for-the-badge&logo=vitest)](https://vitest.dev)

##### Non-reactive primitives:

- [`makeActiveElementListener`](#makeactiveelementlistener) - Listen for changes to the `document.activeElement`.

##### Reactive primitives:

- [`createActiveElement`](#createactiveelement) - Provides reactive signal of `document.activeElement`.

##### Directives:

- [`focus`](#focus) - A directive that notifies you when the element becomes active or inactive.

> **Looking for `makeFocusListener` or `createFocusSignal`?** They moved to [`@solid-primitives/focus`](https://github.com/solidjs-community/solid-primitives/tree/main/packages/focus#makefocuslistener) in version 3.0.0.

## Installation

```bash
npm install @solid-primitives/active-element
# or
yarn add @solid-primitives/active-element
# or
pnpm add @solid-primitives/active-element
```

## `makeActiveElementListener`

###### Added id `@2.0.0`

Attaches event listeners to window, listening for the changes of the `document.activeElement`.

```ts
import { makeActiveElementListener } from "@solid-primitives/active-element";

const [activeElement, setActiveElement] = createSignal(null);
const clear = makeActiveElementListener(el => setActiveElement(el));

// remove listeners (happens also on cleanup)
clear();
```

#### Definition

```ts
function makeActiveElementListener(callback: (element: Element | null) => void): VoidFunction;
```

## `createActiveElement`

Provides reactive signal of `document.activeElement`. Check which element is currently focused.

```tsx repl
import { render } from "@solidjs/web";
import { createActiveElement } from "@solid-primitives/active-element";

function Demo() {
  const activeEl = createActiveElement();
  const label = () => {
    const el = activeEl();
    return el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}` : "none";
  };
  return (
    <>
      <input id="first" placeholder="First name" />
      <input id="last" placeholder="Last name" />
      <button id="action">Button (Tab to it in Safari)</button>
      <p>active element: {label()}</p>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

#### How to use it

```ts
import { createActiveElement } from "@solid-primitives/active-element";

const activeEl = createActiveElement();

createEffect(() => {
  console.log(activeEl()); // T: Element | null
});
```

#### Definition

```ts
function createActiveElement(): Accessor<Element | null>;
```

## `focus`

A ref factory that notifies you when the element becomes active or inactive.

```tsx
const [active, setActive] = createSignal(false)
<input ref={focus(setActive)} />
```

#### Definition

```ts
function focus(callback: (isActive: boolean) => void): (target: Element) => VoidFunction;
```

## Changelog

See [CHANGELOG.md](./CHANGELOG.md)
