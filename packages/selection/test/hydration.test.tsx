import { describe, it, expect, afterEach } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import { untrack } from "solid-js";
import { createSelection } from "@solid-primitives/selection";`;

let input: HTMLInputElement | undefined;
afterEach(() => {
  input?.remove();
  input = undefined;
  delete (globalThis as any).__selection;
  delete (globalThis as any).__selectionAtHydration;
});

const focusInput = (start: number, end: number) => {
  input = document.createElement("input");
  input.value = "hello";
  document.body.appendChild(input);
  input.focus();
  input.setSelectionRange(start, end);
};

describe("selection hydration", () => {
  it("createSelection keeps later siblings hydrating", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [selection] = createSelection();`,
        body: `<b>{String(selection()[1])}</b>`,
      },
      import.meta.dirname,
    ));

  // The server can't know the document's selection, so it renders [null, NaN, NaN]. A selection
  // made before hydration (an autofocused input, or the user typing into the server-rendered page)
  // starts at [null, NaN, NaN] while hydrating and syncs in onSettled.
  it("reads the server's value while hydrating, then the document's selection", async () => {
    focusInput(1, 3);
    await expectPrimitiveHydrates(
      {
        imports,
        setup: `const [selection] = createSelection();
  if (typeof window !== "undefined") {
    (globalThis as any).__selection = selection;
    (globalThis as any).__selectionAtHydration = untrack(selection);
  }`,
        body: `<b id="v">{String(selection()[1])}-{String(selection()[2])}</b>`,
        inspect: container => {
          const v = container.querySelector("#v")!;
          expect((globalThis as any).__selectionAtHydration).toEqual([null, NaN, NaN]);
          flush();
          expect(v.textContent).toBe("1-3");
          expect((globalThis as any).__selection()).toEqual([input, 1, 3]);
        },
      },
      import.meta.dirname,
    );
  });
});
