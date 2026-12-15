import { describe, it, expect } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// createKeyHold creates no reactive nodes on the server, and none that take a hydration id on the
// client, so the ids of later elements line up (#1181).
const imports = `import { untrack } from "solid-js";
import { createKeyHold } from "@solid-primitives/keyboard";`;

const press = (key: string, type: "keydown" | "keyup") => (
  window.dispatchEvent(new KeyboardEvent(type, { key })),
  flush()
);

describe("keyboard hydration", () => {
  it.each([
    ["createKeyHold", `createKeyHold("Alt");`],
    [
      "createKeyHold with preventDefault: false",
      `createKeyHold("Alt", { preventDefault: false });`,
    ],
  ])("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );

  it("createKeyHold reads false while hydrating, then the live state", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const held = createKeyHold("Alt");
  (globalThis as any).__keyHoldHydrating = untrack(held);
  (globalThis as any).__keyHold = held;`,
        body: `<b id="held">{String(held())}</b>`,
        inspect: container => {
          const g = globalThis as any;
          const hydrating = g.__keyHoldHydrating;
          const held = g.__keyHold as () => boolean;
          delete g.__keyHoldHydrating;
          delete g.__keyHold;
          expect(hydrating).toBe(false);
          expect(container.querySelector("#held")!.textContent).toBe("false");
          try {
            press("Alt", "keydown");
            expect(held()).toBe(true);
            expect(container.querySelector("#held")!.textContent).toBe("true");
          } finally {
            press("Alt", "keyup");
          }
          expect(held()).toBe(false);
        },
      },
      import.meta.dirname,
    ));

  // #1199 acceptance case, expected to fail for now: a key hold created outside hydration (a
  // module-level root runs before hydrate()) with the key already held is an already-live
  // source. Solid has no snapshot of the server's `false` for it, so a read while hydrating
  // returns the live `true` and the server's text stays. Reads made while hydrating must return
  // `false`, and readers must switch to the live value once their claim is done.
  it.fails("#1199: createKeyHold created before hydration, key already held", async () => {
    try {
      await expectPrimitiveHydrates(
        {
          imports: `import { createRoot, flush, untrack } from "solid-js";
import { createKeyHold } from "@solid-primitives/keyboard";
const held = createRoot(() => createKeyHold("Alt"));
if (typeof window !== "undefined") {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt" }));
  flush();
}`,
          setup: `(globalThis as any).__keyHoldHydrating = untrack(held);
  (globalThis as any).__keyHold = held;`,
          body: `<b id="held">{String(held())}</b>`,
          inspect: container => {
            const g = globalThis as any;
            const hydrating = g.__keyHoldHydrating;
            const held = g.__keyHold as () => boolean;
            delete g.__keyHoldHydrating;
            delete g.__keyHold;
            flush();
            expect(hydrating).toBe(false);
            expect(held()).toBe(true);
            expect(container.querySelector("#held")!.textContent).toBe("true");
          },
        },
        import.meta.dirname,
      );
    } finally {
      press("Alt", "keyup");
    }
  });
});
