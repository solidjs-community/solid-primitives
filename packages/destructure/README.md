<p>
  <img width="100%" src="https://assets.solidjs.com/banner?type=Primitives&background=tiles&project=Destructure&version=2.0" alt="Solid Primitives Destructure">
</p>

# @solid-primitives/destructure

[![size](https://img.shields.io/badge/size-526_B-blue?style=for-the-badge)](https://bundlephobia.com/package/@solid-primitives/destructure)
[![version](https://img.shields.io/npm/v/@solid-primitives/destructure?style=for-the-badge)](https://www.npmjs.com/package/@solid-primitives/destructure)
[![stage](https://img.shields.io/endpoint?style=for-the-badge&url=https%3A%2F%2Fraw.githubusercontent.com%2Fsolidjs-community%2Fsolid-primitives%2Fmain%2Fassets%2Fbadges%2Fstage-2.json)](https://github.com/solidjs-community/solid-primitives#contribution-process)
[![tested with vitest](https://img.shields.io/badge/tested_with-vitest-6E9F18?style=for-the-badge&logo=vitest)](https://vitest.dev)

Primitive for destructuring reactive objects _– like props or stores –_ or signals of them into a separate accessors updated individually.

## Installation

```bash
npm install @solid-primitives/destructure
# or
pnpm add @solid-primitives/destructure
# or
yarn add @solid-primitives/destructure
```

> Requires **Solid 2.0** (`solid-js ^2.0.0-beta.10`). For Solid 1.x use v0.2.x.

## `destructure`

Spreads an reactive object _(store or props)_ or a reactive object signal into a tuple/map of signals for each object key.

```tsx repl
import { render } from "@solidjs/web";
import { createMemo, createSignal } from "solid-js";
import { destructure } from "@solid-primitives/destructure";

function Demo() {
  const [user, setUser] = createSignal({ name: "John", age: 36 });
  const { name, age } = destructure(user);
  // only re-runs when `name` changes — not when `age` does
  let runs = 0;
  const greeting = createMemo(() => `Hello ${name()}! (computed ${++runs}x)`);
  return (
    <>
      <input value={name()} onInput={e => setUser(u => ({ ...u, name: e.currentTarget.value }))} />
      <button onClick={() => setUser(u => ({ ...u, age: u.age + 1 }))}>Birthday</button>
      <p>{greeting()}</p>
      <p>age: {age()}</p>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

#### Import

```ts
import { destructure } from "@solid-primitives/destructure";
```

#### How to use it

`destructure` is a reactive primitive, hence needs to be used under a reactive root. Pass a reactive object or a signal as its first argument, and configure its behavior via options:

- `memo` - wraps accessors in `createMemo`, making each property update independently. _(enabled by default for signal source)_
- `lazy` - property accessors are created on key read. enable if you want only a subset of source properties, or to use properties initially missing
- `deep` - destructure nested objects recursively
- `name` - debug name passed to internal `createMemo` calls _(dev mode only)_
- `equals` - custom equality function passed to internal `createMemo` calls

```ts
// spread tuples
const [first, second, third] = destructure(() => [1, 2, 3]);
first(); // => 1
second(); // => 2
third(); // => 3

// spread objects
const { name, age } = destructure({ name: "John", age: 36 });
name(); // => "John"
age(); // => 36
```

#### Spread component props

```tsx
const ListItem: Component<{ title: string; label: string; highlight: boolean }> = props => {
  const { title, label, highlight } = destructure(props);
  return <h2>{title()}</h2>;
};
```

#### Caching keys (memo)

By default keys of an accessor source are **cached** and keys of an object source **are not**. _(reactive objet like stores and props should be fine-grained anyway)_ But caching can be controlled by specifying a `memo` property in options.

```ts
const [store, setStore] = createStore({
  user: {
    name: "John",
    lastName: "Brown",
    age: 25,
  },
});
// disable memo (for accessors is enabled by default)
const { name, lastName, age } = destructure(() => store.user, { memo: false });
```

#### Destructuring nested objects

The `deep` flag causes the all the nested objects to be destructured into signals as well.

```ts
const [store, setStore] = createStore({
  user: {
    name: "Johnny",
    lastName: "Bravo",
    age: 19,
  },
});

const {
  user: { name, lastName, age },
} = destructure(store, { deep: true });

name(); // => "Johnny"
```

#### Lazy vs Eager Evaluation

By default, `destructure` loops over all the available keys eagerly - on init. Lazy evaluation can be enabled via `lazy` flag.

##### Accessing keys initially missing

Lazy access allows for getting hold of accessors to keys that are not in the object yet, while still being reactive, and updating when that key will be added.

```ts
const [user, setUser] = createSignal({
  name: "John",
  lastName: "Brown",
});
const { age } = destructure(user, { lazy: true });
age(); // => undefined (not an error though)

setUser(p => ({
  ...p,
  age: 34,
}));
age(); // => 34
```

##### Caching only used properties

When [caching](#caching-keys-memo) is enabled, eager evaluation will create memos for each key, regardless of if it was accessed or not. As `lazy` waits for your read, the memos are created only for accessed keys.

```ts
const [user, setUser] = createSignal({
  name: "John",
  lastName: "Brown",
  age: 25,
});
// only the `age` key will be cached
const { age } = destructure(user, { lazy: true });
```

##### Spreading limitations

No `{...obj}` or `[...list]` is possible with `lazy`, all the keys have to accessed directly.

```ts
const obj = destructure(user, { lazy: true });
// this won't work:
const newObj = { ...obj };
```

Only initially available indexes can be accessed while using this syntax: `[a, b] = list`

```ts
// DO NOT do this:
const [a, b, c] = destructure([1, 2], { lazy: true });
a(); // => 1
b(); // => 2
c(); // error (c will be undefined)

// Do this instead:
const list = destructure([1, 2], { lazy: true });
const [a, b] = list;
const c = list[2];
a(); // => 1
b(); // => 2
c(); // => undefined (no error)
```

### Acknowledgements

- This package was initially based on the implementation of `spread` and `destructure` in [solid-use](https://github.com/LXSMNSYC/solid-use).

## Changelog

See [CHANGELOG.md](./CHANGELOG.md)
