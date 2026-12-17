<p>
  <img width="100%" src="https://assets.solidjs.com/banner?type=Primitives&background=tiles&project=Selection&version=2.0" alt="Solid Primitives Selection">
</p>

# @solid-primitives/selection

[![size](https://img.shields.io/badge/size-918_B-blue?style=for-the-badge)](https://bundlephobia.com/package/@solid-primitives/selection)
[![version](https://img.shields.io/npm/v/@solid-primitives/selection?style=for-the-badge)](https://www.npmjs.com/package/@solid-primitives/selection)
[![stage](https://img.shields.io/endpoint?style=for-the-badge&url=https%3A%2F%2Fraw.githubusercontent.com%2Fsolidjs-community%2Fsolid-primitives%2Fmain%2Fassets%2Fbadges%2Fstage-0.json)](https://github.com/solidjs-community/solid-primitives#contribution-process)
[![tested with vitest](https://img.shields.io/badge/tested_with-vitest-6E9F18?style=for-the-badge&logo=vitest)](https://vitest.dev)

Primitive that helps reactively reading/setting cursor position and selections both in text fields and contenteditable elements.

## Installation

```bash
npm install @solid-primitives/selection
# or
yarn add @solid-primitives/selection
# or
pnpm add @solid-primitives/selection
```

**Requires**: `solid-js@^2.0.0-beta.10` and `@solidjs/web@^2.0.0-beta.10`

## Usage

### createSelection

Reactively reads and sets the cursor position / selection in inputs, textareas and contentEditable elements.

```tsx repl
import { render } from "@solidjs/web";
import { createSelection } from "@solid-primitives/selection";

function Demo() {
  let editor!: HTMLDivElement;
  const [selection, setSelection] = createSelection();
  return (
    <>
      <div
        ref={el => (editor = el)}
        contenteditable
        style={{ border: "1px solid #ccc", padding: "4px" }}
      >
        Hello, <b>World</b>!
      </div>
      <button onClick={() => setSelection([editor, 7, 12])}>Select "World"</button>
      <button onClick={() => setSelection([editor, 13, 13])}>Cursor to end</button>
      <button onClick={() => setSelection([null, NaN, NaN])}>Clear</button>
      <p>
        {selection()[0]
          ? `${selection()[0]!.tagName.toLowerCase()}: ${selection()[1]}–${selection()[2]}`
          : "nothing selected"}
      </p>
    </>
  );
}

render(() => <Demo />, document.getElementById("app")!);
```

The format of the getter output and setter input is `HTMLSelection`, consisting of a tuple of the node in which the selection happens and a start and end offset within the text content. The offsets count from zero, so `1` would be the second character.

```ts
import { createSelection } from "@solid-primitives/selection";

const [selection, setSelection] = createSelection();

// nothing is selected:
selection(); // [null, NaN, NaN]

// select the second to fourth letter inside a contentEditable div:
setSelection([document.querySelector("div[contenteditable]"), 1, 3]);
selection(); // [HTMLDivElement, 1, 3]

// change the selection to a cursor behind the fourth letter inside the first input:
setSelection([document.querySelector("input"), 3, 3]);
selection(); // [HTMLInputElement, 3, 3]

// remove the selection again:
setSelection([null, NaN, NaN]);
```

Gets and sets the selection. Handles input, textarea, contentEditable elements and plain text. Use it to manipulate or keep the cursor / selection when overwriting values or innerHTML. In order to use it with an input mask to apply it to a contentEditable element, you can use:

```ts
import { createSelection } from "@solid-primitives/selection";
import { anyMaskToFn } from "@solid-primitives/input-mask";

const [selection, setSelection] = createSelection();

const ibanMask = anyMaskToFn("aa99999999999999999999");

const inputMaskHandler = ev => {
  const [node, start, end] = selection();
  if (ev.currentTarget === node) {
    const [value, selection] = ibanMask(node.innerHTML, [start, end]);
    node.innerHTML = value;
    setSelection([node, selection[0], selection[1]]);
  }
};

return <div contenteditable onInput={inputMaskHandler}></div>;
```

For more information about input-mask, see its [README.md](../input-mask/README.md).

#### Server rendering and hydration

The server can't see the document's selection, so there `selection()` is always `[null, NaN, NaN]`. While hydrating, the client reads the same, even if something was already selected (an autofocused input, say). Read after that, it returns the document's selection: a reader served the server's value re-runs on the next selection change, or when hydration ends.

#### By-product: getTextNodes

Since we need it for the selection inside contentEditable elements, there is a function called `getTextNodes` that will return all text nodes inside the given DOM node in their actual order, even if encapsulated by other elements:

```ts
import { getTextNodes } from "@solid-primitives/select";

getTextNodes(div); // [Text, Text, Text]
```

At some point, this might move into the [utils](../utils/README.md) package if used by other primitives, but in this case, it will be re-exported not to break compatibility.

## Changelog

See [CHANGELOG.md](./CHANGELOG.md)
