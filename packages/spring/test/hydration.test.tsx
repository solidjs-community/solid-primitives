import { describe, it, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import { untrack } from "solid-js";
import { createSpring, createDerivedSpring } from "@solid-primitives/spring";`;

// createSpring creates only plain signals. createDerivedSpring's follow-the-target effect is
// client-only and transparent, so it takes no hydration id (#1181). Both start at the target value
// on the server and on the hydrating client.
const cases: [string, string][] = [
  ["createSpring", `const [spring] = createSpring(5);`],
  [
    "createSpring with accessor options",
    `const [spring] = createSpring(5, () => ({ stiffness: 0.2 }));`,
  ],
  ["createDerivedSpring", `const spring = createDerivedSpring(() => 5);`],
  [
    "createDerivedSpring with accessor options",
    `const spring = createDerivedSpring(() => 5, () => ({ stiffness: 0.2, damping: 0.5 }));`,
  ],
];

describe("spring hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `${setup}
  (globalThis as any).__spring = untrack(spring);`,
        body: `<b id="value">{spring()}</b>`,
        inspect: container => {
          const hydrating = (globalThis as any).__spring;
          delete (globalThis as any).__spring;
          expect(hydrating).toBe(5);
          expect(container.querySelector("#value")!.textContent).toBe("5");
        },
      },
      import.meta.dirname,
    ),
  );
});
