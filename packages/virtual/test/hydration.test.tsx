import { describe, it } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import { createVirtualList } from "@solid-primitives/virtual";`;

const cases: [string, string, string?][] = [
  [
    "createVirtualList (fixed height)",
    `const [virtual] = createVirtualList({ items: [0, 1, 2, 3, 4], rootHeight: 20, rowHeight: 10 });`,
    `<div>{virtual().containerHeight}</div>`,
  ],
  [
    "createVirtualList (variable height)",
    `const [virtual] = createVirtualList({ items: [0, 1, 2, 3, 4], rootHeight: 20, rowHeight: i => (i % 2 ? 20 : 10) });`,
    `<div>{virtual().containerHeight}</div>`,
  ],
  [
    "createVirtualList (measured height)",
    `const [virtual] = createVirtualList({ items: [0, 1, 2, 3, 4], rootHeight: 20, estimatedRowHeight: 10 });`,
    `<div>{virtual().containerHeight}</div>`,
  ],
];

describe("virtual hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup, body) =>
    expectPrimitiveHydrates({ imports, setup, body }, import.meta.dirname),
  );
});
