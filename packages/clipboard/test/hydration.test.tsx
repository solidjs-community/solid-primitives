import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// jsdom has no navigator.clipboard. Install a minimal stub for the client half; vitest runs files
// in one worker (isolate: false), so restore the previous descriptor after.
const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
beforeAll(() => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      addEventListener: () => {},
      removeEventListener: () => {},
      read: async () => [],
      readText: async () => "",
      write: async () => {},
      writeText: async () => {},
    },
  });
});
afterAll(() => {
  if (original) Object.defineProperty(navigator, "clipboard", original);
  else delete (navigator as any).clipboard;
});

const imports = `import { createSignal } from "solid-js";
import { createClipboard, createCopyToClipboard, copyToClipboard } from "@solid-primitives/clipboard";`;

// The server returns a stub and creates no reactive nodes; the client's memo and data effect are
// transparent, so later siblings keep their hydration ids (#1181).
const cases: [string, string][] = [
  ["createClipboard()", `createClipboard();`],
  ["createClipboard(data)", `const [d] = createSignal("x"); createClipboard(d);`],
  ["createClipboard(data, false)", `const [d] = createSignal("x"); createClipboard(d, false);`],
  ["createCopyToClipboard", `createCopyToClipboard();`],
  ["copyToClipboard (ref factory)", `copyToClipboard();`],
];

describe("clipboard hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );

  it("createClipboard's items read [] while hydrating, as on the server", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [items] = createClipboard();`,
        body: `<b id="value">{items().length}</b>`,
        inspect: container => {
          expect(container.querySelector("#value")!.textContent).toBe("0");
        },
      },
      import.meta.dirname,
    ));
});
