import { describe, it, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// The server returns stubs and creates no reactive nodes; on the client the per-source memos are
// transparent and the history store lives in a detached root, so neither takes a hydration id
// (#1181).
const imports = `import { createSignal } from "solid-js";
import { createUndoHistory } from "@solid-primitives/history";`;

const cases: [string, string][] = [
  [
    "a single source",
    `const [a, setA] = createSignal(0);
  const history = createUndoHistory(() => { const v = a(); return () => setA(v); });`,
  ],
  [
    "an array of sources with a limit",
    `const [a, setA] = createSignal(0);
  const [b, setB] = createSignal("x");
  const history = createUndoHistory(
    [() => { const v = a(); return () => setA(v); }, () => { const v = b(); return () => setB(v); }],
    { limit: 5 },
  );`,
  ],
];

describe("history hydration", () => {
  it.each(cases)("createUndoHistory with %s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates(
      {
        imports,
        setup,
        // canUndo/canRedo are read in render, as the README's undo/redo buttons do.
        body: `<b id="value">{String(history.canUndo())}/{String(history.canRedo())}</b>`,
        inspect: container => {
          expect(container.querySelector("#value")!.textContent).toBe("false/false");
        },
      },
      import.meta.dirname,
    ),
  );
});
