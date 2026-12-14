import { describe, it, expect, afterEach } from "vitest";
import { createRoot, flush } from "solid-js";
import { createSelection } from "../src/index.js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import { untrack } from "solid-js";
import { createSelection } from "@solid-primitives/selection";`;

let input: HTMLInputElement | undefined;
afterEach(() => {
  input?.remove();
  input = undefined;
  delete (globalThis as any).__selection;
  delete (globalThis as any).__selectionAtHydration;
  delete (globalThis as any).__sharedSelection;
});

const focusInput = (start: number, end: number) => {
  input = document.createElement("input");
  input.value = "hello";
  document.body.appendChild(input);
  input.focus();
  input.setSelectionRange(start, end);
};

describe("selection hydration", () => {
  // The server creates no reactive nodes; the client's effect is transparent (#1181).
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
  // must not be read while hydrating; it shows up once hydration settles.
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

  // A selection created outside hydration (a module-level root) already holds the document's
  // selection; components hydrating later must still read the server's value.
  it("a selection created before hydration reads the server's value while hydrating, then the live one", async () => {
    focusInput(1, 3);
    const dispose = createRoot(dispose => {
      (globalThis as any).__sharedSelection = createSelection()[0];
      return dispose;
    });
    flush();
    expect((globalThis as any).__sharedSelection()).toEqual([input, 1, 3]);
    try {
      await expectPrimitiveHydrates(
        {
          imports,
          setup: `const selection = typeof window === "undefined"
    ? createSelection()[0]
    : (globalThis as any).__sharedSelection;
  if (typeof window !== "undefined") (globalThis as any).__selectionAtHydration = untrack(selection);`,
          body: `<b id="v">{String(selection()[1])}-{String(selection()[2])}</b>`,
          inspect: container => {
            const v = container.querySelector("#v")!;
            expect((globalThis as any).__selectionAtHydration).toEqual([null, NaN, NaN]);
            // Hydration ending re-runs the reader, with no selection change needed.
            flush();
            expect(v.textContent).toBe("1-3");
            // Later changes still reach it.
            input!.setSelectionRange(2, 4);
            document.dispatchEvent(new Event("selectionchange"));
            flush();
            expect(v.textContent).toBe("2-4");
          },
        },
        import.meta.dirname,
      );
    } finally {
      dispose();
    }
  });
});
