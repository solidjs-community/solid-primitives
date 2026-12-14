<p>
  <img width="100%" src="https://assets.solidjs.com/banner?type=Primitives&background=tiles&project=JSX%20Tokenizer&version=2.0" alt="Solid Primitives JSX Tokenizer">
</p>

# @solid-primitives/jsx-tokenizer

[![version](https://img.shields.io/npm/v/@solid-primitives/jsx-tokenizer?style=for-the-badge)](https://www.npmjs.com/package/@solid-primitives/jsx-tokenizer)
[![stage](https://img.shields.io/endpoint?style=for-the-badge&url=https%3A%2F%2Fraw.githubusercontent.com%2Fsolidjs-community%2Fsolid-primitives%2Fmain%2Fassets%2Fbadges%2Fstage-2.json)](https://github.com/solidjs-community/solid-primitives#contribution-process)
[![tested with vitest](https://img.shields.io/badge/tested_with-vitest-6E9F18?style=for-the-badge&logo=vitest)](https://vitest.dev)

A set of primitives that help safely pass data through JSX to the parent component using [token components](#createtoken).

This pattern is very useful when you want to use JSX to create a declarative API for your components. It lets you resolve the JSX structure and pass the data to the parent component without triggering rendering of the children - it puts the parent in control over what getting rendered.

- [`createTokenizer`](#createtokenizer) — Creates a JSX Tokenizer that can be used to create multiple token components with the same id.
- [`createToken`](#createtoken) — Creates a token component for passing custom data through JSX structure.
- [`createObjectToken`](#createobjecttoken) — Creates a token component whose tokens survive Solid's `children()` helper and context providers.
- [`resolveTokens`](#resolvetokens) — Resolves passed JSX structure, searching for tokens with the given tokenizer id.
- [`isToken`](#istoken) — Checks if passed value is a token created by the corresponding jsx-tokenizer.

## Installation

```bash
npm install @solid-primitives/jsx-tokenizer
# or
pnpm add @solid-primitives/jsx-tokenizer
# or
yarn add @solid-primitives/jsx-tokenizer
```

## `createTokenizer`

Creates a JSX Tokenizer that can be used to create multiple token components with the same id and resolve their data from the JSX Element structure.

```tsx repl
import { render, type JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";
import { createTokenizer, createToken, resolveTokens } from "@solid-primitives/jsx-tokenizer";

type Food = { kind: "fruit" | "veg"; name: string };
const FoodTokenizer = createTokenizer<Food>({ name: "food" });
const Fruit = createToken(FoodTokenizer, (props: { name: string }) => ({
  kind: "fruit",
  name: props.name,
}));
const Veg = createToken(FoodTokenizer, (props: { name: string }) => ({
  kind: "veg",
  name: props.name,
}));

function Basket(props: { children: JSX.Element }) {
  const tokens = resolveTokens(FoodTokenizer, () => props.children);
  return (
    <ul>
      <For each={tokens()}>
        {token => (
          <li>
            {token.data.kind}: {token.data.name}
          </li>
        )}
      </For>
    </ul>
  );
}

function Demo() {
  const [more, setMore] = createSignal(false);
  return (
    <>
      <button onClick={() => setMore(m => !m)}>{more() ? "Remove" : "Add"} carrot</button>
      <Basket>
        <Fruit name="apple" />
        <Veg name="leek" />
        <Show when={more()}>
          <Veg name="carrot" />
        </Show>
      </Basket>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

### How to use it

`createTokenizer` takes an optional options param with `name` property to identify the parser during development.

It also a generic type representing the union of accepted token data.

```tsx
import { createTokenizer, createToken, resolveTokens } from "@solid-primitives/jsx-tokenizer";

const Tokenizer = createTokenizer<Token1 | Token2>({
  name: "Example Tokenizer", // optional (used for warnings during development)
});

// lets you create multiple token components with the same id:
const MyTokenA = createToken(Tokenizer, props => ({ type: "A" }));

const MyTokenB = createToken(Tokenizer, props => ({ type: "B" }));

function ParentComponent(props) {
  const tokens = resolveTokens(Tokenizer, () => props.children);
  return (
    <ul>
      <For each={tokens()}>{token => <li>{token.data.type}</li>}</For>
    </ul>
  );
}

<ParentComponent>
  <MyTokenA />
  <MyTokenB />
</ParentComponent>;
```

## `createToken`

Creates a token component for passing custom data through JSX structure.

```tsx repl
import { render } from "@solidjs/web";
import { createSignal, For } from "solid-js";
import { createToken, resolveTokens } from "@solid-primitives/jsx-tokenizer";

// no tokenizer passed: the token component is its own tokenizer
const Crumb = createToken(
  (props: { label: string }) => props.label,
  props => <em>{props.label}</em>, // fallback when rendered outside resolveTokens
);

function Demo() {
  const [path, setPath] = createSignal(["Home", "Docs"]);
  const crumbs = resolveTokens(Crumb, () => (
    <For each={path()}>{label => <Crumb label={label} />}</For>
  ));
  return (
    <>
      <button onClick={() => setPath(p => [...p, `Page ${p.length}`])}>Go deeper</button>
      <p>
        {crumbs()
          .map(token => token.data)
          .join(" / ")}
      </p>
      <p>
        Rendered directly: <Crumb label="fallback" />
      </p>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

The token component can be used as a normal component in JSX.

When resolved by [`resolveTokens`](#resolvetokens) it will return the data passed to it.

But when resolved normally (e.g. using the `children()` helper) it will return the fallback JSX Element.

### How to use it

`createToken` takes three parameters: (all are optional)

- `tokenizer` - identity object returned by [`createTokenizer`](#createtokenizer) or other token component. If not passed, a new tokenizer id will be created. _(If not passed, a new tokenizer id will be created.)_
- `tokenData` - function that returns the data of the token _(if one isn't passed, props will be used as data)_
- `render` - function that returns the fallback JSX Element to render _(If not passed, the token will render nothing and warn in development.)_

```tsx
import { createToken } from "@solid-primitives/jsx-tokenizer";

const TokenExample = createToken(
  // identity object returned by `createTokenizer` or other token component
  parser,
  // function that returns the data of the token - called when the token is resolved by `resolveTokens`
  (props: { id: string }) => {
    const value = Math.random();
    return {
      props,
      value,
    };
  },
  // function that returns the fallback JSX Element to render - called when the token rendered by Solid
  props => <span>{props.id}</span>,
);
```

This token can then be used inside JSX as a component:

```tsx
const Child = () => {
  return <TokenExample id="id" />;
};
```

TokenExample is typed as a JSXElement, this is so TokenExample can be used in JSX without causing type-errors.

### Using without tokenizer

If `createToken` is called without a tokenizer, it will create a new tokenizer id by itself. Then the token component can be used in `resolveTokens` as the tokenizer in the same way as if it was created with `createTokenizer`.

```tsx
import { createToken, resolveTokens } from "@solid-primitives/jsx-tokenizer";

function Tabs<T>(props: { children: (Tab: Component<{ value: T }>) => JSX.Element; active: T }) {
  const Tab = createToken((props: { value: T }) => props.value);
  // resolveTokens will look for tokens created by Tab component
  const tokens = resolveTokens(Tab, () => props.children(Tab));
  return (
    <ul>
      <For each={tokens()}>
        {token => <li class={{ active: token.data === props.active }}>{token.data}</li>}
      </For>
    </ul>
  );
}

// usage
<Tabs active="tab1">
  {Tab => (
    <>
      <Tab value="tab1" />
      <Tab value="tab2" />
    </>
  )}
</Tabs>;
```

## `createObjectToken`

Creates a token component like [`createToken`](#createtoken), but the token element is a plain `{ data }` object instead of a function.

```tsx repl
import { render, type JSX } from "@solidjs/web";
import { children, createContext, createSignal, For, useContext } from "solid-js";
import { createObjectToken, resolveTokens } from "@solid-primitives/jsx-tokenizer";

const Prefix = createContext("-");
// tokenData runs under the token's JSX owner, so it can read contexts
const Item = createObjectToken(
  (props: { label: string }) => `${useContext(Prefix)} ${props.label}`,
);

function List(props: { children: JSX.Element }) {
  // object tokens survive children() (and context providers) untouched
  const resolved = children(() => props.children);
  const tokens = resolveTokens(Item, resolved);
  return (
    <ul>
      <For each={tokens()}>{token => <li>{token.data}</li>}</For>
    </ul>
  );
}

function Demo() {
  const [count, setCount] = createSignal(2);
  return (
    <>
      <button onClick={() => setCount(c => c + 1)}>Add item</button>
      <List>
        <Prefix value="*">
          <For each={Array.from({ length: count() }, (_, i) => i + 1)}>
            {n => <Item label={`item ${n}`} />}
          </For>
        </Prefix>
      </List>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

Tokens created by `createToken` are functions, so anything that resolves children before you do — Solid's `children()` helper, a context provider, a transition group — calls them as if they were elements (rendering their fallback, or nothing with a warning) and they can't be found by `resolveTokens` anymore. Object tokens aren't functions, so they pass through that resolution untouched and can still be parsed afterwards.

It takes the same `tokenizer` and `tokenData` parameters as `createToken`, but no `render` fallback. Both kinds of tokens can share a tokenizer and are resolved by the same `resolveTokens` and `isToken` calls.

```ts
// Type
function createObjectToken<TProps extends object, TData>(
  tokenizer: JSXTokenizer<TData>,
  tokenData: (props: TProps) => TData,
): TokenComponent<TProps, TData>;
function createObjectToken<TData extends object>(tokenizer?: JSXTokenizer<TData>): TokenComponent<TData>;
function createObjectToken<TProps extends object, TData>(
  tokenData: (props: TProps) => TData,
): TokenComponent<TProps, TData>;

// Example
import { createObjectToken, resolveTokens } from "@solid-primitives/jsx-tokenizer";
import { children } from "solid-js";

const Item = createObjectToken((props: { label: string }) => ({ label: props.label }));

function List(props: { children: JSX.Element }) {
  // children() (or a context provider) keeps object tokens as they are
  const resolved = children(() => props.children);
  const tokens = resolveTokens(Item, resolved);
  return (
    <ul>
      <For each={tokens()}>{token => <li>{token.data.label}</li>}</For>
    </ul>
  );
}

<List>
  <ThemeContext value="dark">
    <Item label="a" />
    <Item label="b" />
  </ThemeContext>
</List>;
```

The `tokenData` function runs when the token component is created, under its JSX owner, so it can read contexts provided between the parent and the token.

> **Note:** object tokens can't be rendered. Never insert them into JSX (e.g. `<>{tokens()}</>`) — a lone object token is skipped with an `UNRECOGNIZED_INSERT_VALUE` warning in development, but an object token mixed with other elements makes the DOM insertion throw. Use `createToken` with a `render` fallback if the tokens need to be renderable.

## `resolveTokens`

A function similar to Solid's [`children()`](https://docs.solidjs.com/reference/solid-js/components-context/children). Resolves passed JSX structure, searching for tokens with the given tokenizer id.

```tsx repl
import { render } from "@solidjs/web";
import { createSignal, Show } from "solid-js";
import { createToken, resolveTokens } from "@solid-primitives/jsx-tokenizer";

const Action = createToken((props: { label: string }) => props.label);
const Divider = createToken(() => "---");

function Demo() {
  const [admin, setAdmin] = createSignal(false);
  // resolve two token families in one pass, without rendering the children
  const tokens = resolveTokens([Action, Divider], () => (
    <>
      <Action label="Open" />
      <Action label="Save" />
      <Show when={admin()}>
        <Divider />
        <Action label="Delete" />
      </Show>
    </>
  ));
  return (
    <>
      <button onClick={() => setAdmin(a => !a)}>Toggle admin</button>
      <pre>
        {tokens()
          .map(token => token.data)
          .join("\n")}
      </pre>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

### How to use it

`resolveTokens` takes three parameters:

- `tokenizer` - identity object returned by [`createTokenizer`](#createtokenizer) or a token component. An array of multiple tokenizers can be passed.
- `fn` accessor that returns a JSX Element (e.g. `() => props.children`)
- `options` options for the resolver:
  - `includeJSXElements` - if `true`, other JSX Elements will be included in the result array (default: `false`)

`resolveTokens` will return a signal that returns an array of resolved tokens and JSX Elements.

Token data is available on the `data` property of the token.

```tsx
import { children } from "solid-js";
import { resolveTokens } from "@solid-primitives/jsx-tokenizer";

const tokens = resolveTokens(tokenizer, () => props.children);

createEffect(
  () => tokens(),
  tokens => {
    // token is a function that returns the JSX Element fallback
    // token.data is the data returned by the tokenData function
    tokens.forEach(token => console.log(token.data));
  },
);

// the return value of resolveTokens can be rendered (will render the fallback JSX Elements);
// resolve it with `children()` first so it hydrates (see the note below)
const els = children(() => tokens());
return <>{els()}</>;
```

> **Note:** in a server-rendered app, resolve the tokens with Solid's `children()` before inserting them into JSX, as above. Inserting `tokens()` directly renders each token's fallback inside the insert, which the server and the hydrating client do under different owners: the fallbacks get different hydration ids, so the client creates detached copies and the server-rendered ones stay inert. `children()` renders them inside its own memo on both sides. Rendering from `token.data` needs nothing extra.

### Resolve JSX Elements with `resolveTokens`

If you want to resolve the JSX Elements as well, you can pass `{ includeJSXElements: true }` as the third parameter to `resolveTokens`.

Use [`isToken`](#istoken) to validate if a value is a token created by the corresponding jsx-tokenizer.

```tsx
import { children } from "solid-js";
import { resolveTokens, isToken } from "@solid-primitives/jsx-tokenizer";

const els = resolveTokens(tokenizer, () => props.children, {
  includeJSXElements: true,
});

createEffect(
  () => els(),
  els => {
    els.forEach(el => {
      if (!isToken(tokenizer, el)) {
        // el is a normal JSX Element
        return;
      }
      // token is a function that returns the JSX Element fallback
      // token.data is the data returned by the tokenData function
      console.log(el.data);
    });
  },
);

// the return value of resolveTokens can be rendered (resolve it with `children()` first, see above)
const resolved = children(() => els());
return <>{resolved()}</>;
```

### Resolve multiple tokenizers

If you want to resolve multiple tokenizers at once, you can pass an array of tokenizers as the first parameter to `resolveTokens`.

```tsx
import { resolveTokens } from "@solid-primitives/jsx-tokenizer";

const els = resolveTokens([tokenizer1, tokenizer2, MyTokenComponent], () => props.children);
```

### Usage with Context API

Since `resolveTokens` is eagerly resolving the JSX structure, if you want to provide context for the tokens to be accessed in the `tokenData` function, you have to wrap `resolveTokens` with the provider:

```tsx
function ParentComponent(props) {
  return (
    <MyContext value={{} /* some value */}>
      {untrack(() => {
        const tokens = resolveTokens(tokenizer, () => props.children);

        // handle tokens ...

        return <>{tokens()}</>;
      })}
    </MyContext>
  );
}
```

Also if you should be wary of placing context providers in between the component resolving the tokens and tokens passed as children. This will cause the context to be available in the `tokenData` function, but not necessarily when resolving the children of the tokens - as it might happen asynchronously under a different owner.

For example, [`@solidjs/router`](https://github.com/solidjs/solid-router) which uses the same pattern, will break if you put a context provider between the `<Routes />` and `<Route />` components.

```tsx
// this will break
function App() {
  return (
    <Routes>
      <MyContext value={{} /* some value */}>
        {/*
          <Route> component prop is not rendered immediately, it is rendered within <Routes>
          as later time, so the context will not be available in Home component
        */}
        <Route path="/" component={Home} />
      </MyContext>
    </Routes>
  );
}

function Home() {
  const ctx = useContext(MyContext);
  ctx; // => undefined
}

// do this instead
function App() {
  return (
    <MyContext value={{} /* some value */}>
      <Routes>
        <Route path="/" component={Home} />
      </Routes>
    </MyContext>
  );
}
```

## `isToken`

A function to validate if a value is a token created by the corresponding jsx-tokenizer.

```tsx repl
import { render } from "@solidjs/web";
import { createSignal, For } from "solid-js";
import { createToken, isToken, resolveTokens } from "@solid-primitives/jsx-tokenizer";

const Note = createToken((props: { text: string }) => props.text);

function Demo() {
  const [notes, setNotes] = createSignal(["first"]);
  const items = resolveTokens(
    Note,
    () => (
      <>
        <p>Plain paragraph</p>
        <For each={notes()}>{text => <Note text={text} />}</For>
        <p>Another paragraph</p>
      </>
    ),
    { includeJSXElements: true },
  );
  return (
    <>
      <button onClick={() => setNotes(ns => [...ns, `note ${ns.length + 1}`])}>Add note</button>
      <For each={items()}>
        {item => (isToken(Note, item) ? <strong>Token: {item.data}</strong> : <>{item}</>)}
      </For>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

### How to use it

`isToken` takes a value, often this would be a JSXElement. The function returns `false` in case the value is not a token created by the corresponding jsx-tokenizer. In case the value is a token `isToken` returns the value cast to a `token`.

```tsx
const token = props.children[0]; // value is typed as a JSXElement
if (!isToken(tokenizer, token)) return;
token; // token is typed as UnionOfAcceptedTokens
```

`isToken` can take an array of tokenizers as the first parameter. In this case it will return `false` if the value is not a token created by any of the tokenizers.

```tsx
isToken([tokenizer1, tokenizer2, MyTokenComponent], token);
```

## Changelog

See [CHANGELOG.md](./CHANGELOG.md)
