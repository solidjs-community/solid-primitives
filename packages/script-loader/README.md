<p>
  <img width="100%" src="https://assets.solidjs.com/banner?type=Primitives&background=tiles&project=Script%20Loader&version=2.0" alt="Solid Primitives Script Loader">
</p>

# @solid-primitives/script-loader

[![size](https://img.shields.io/badge/size-555_B-blue?style=for-the-badge)](https://bundlephobia.com/package/@solid-primitives/script-loader)
[![size](https://img.shields.io/npm/v/@solid-primitives/script-loader?style=for-the-badge)](https://www.npmjs.com/package/@solid-primitives/script-loader)
[![stage](https://img.shields.io/endpoint?style=for-the-badge&url=https%3A%2F%2Fraw.githubusercontent.com%2Fsolidjs-community%2Fsolid-primitives%2Fmain%2Fassets%2Fbadges%2Fstage-3.json)](https://github.com/solidjs-community/solid-primitives#contribution-process)
[![tested with vitest](https://img.shields.io/badge/tested_with-vitest-6E9F18?style=for-the-badge&logo=vitest)](https://vitest.dev)

Creates a primitive to load scripts dynamically, either for external services or jsonp requests

## Installation

```
npm install @solid-primitives/script-loader
# or
yarn add @solid-primitives/script-loader
# or
pnpm add @solid-primitives/script-loader
```

## How to use it

### createScriptLoader

Appends a script (by URL or inline source) to `document.head` and removes it when the owner is disposed.

```tsx repl
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import { createScriptLoader } from "@solid-primitives/script-loader";

function Demo() {
  const [status, setStatus] = createSignal("loading...");
  createScriptLoader({
    src: "https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.3/dist/confetti.browser.min.js",
    onLoad: () => setStatus("loaded"),
    onError: () => setStatus("failed to load"),
  });
  return (
    <>
      <p>canvas-confetti: {status()}</p>
      <button disabled={status() !== "loaded"} onClick={() => (window as any).confetti()}>
        Confetti!
      </button>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

createScriptLoader expects a props object with a `src` property. All the other props will be spread to the script element.

The `src` prop is required and will be used to set the `src` or `textContent` attribute. It can be a string or an accessor. Start the URL of a file in the same folder with `./`: a bare `script.js` is taken as code.

```ts
import { createScriptLoader } from "@solid-primitives/script-loader";

// For example, to use recaptcha:
createScriptLoader({
  src: "https://www.google.com/recaptcha/enterprise.js?render=my_token",
  async onLoad() {
    await grecaptcha.enterprise.ready();
    const token = await grecaptcha.enterprise.execute("my_token", { action: "login" });
    // do your stuff...
  },
});

// or pinterest embeds:
createScriptLoader({
  src: '!function(a,b,c){var d,e,f;d="PIN_"+~~((new Date).getTime()/864e5),...',
  onLoad() {
    window?.PinUtils?.build();
  },
});
```

## Definition

```ts
function createScriptLoader(props: ScriptProps): HTMLScriptElement | undefined; // script element with be undefined only on the server

type ScriptProps = Omit<ComponentProps<"script">, "src" | "textContent"> & {
  /** URL or source of the script to load. */
  src: string | Accessor<string>;
};
```

## Changelog

See [CHANGELOG.md](./CHANGELOG.md)
