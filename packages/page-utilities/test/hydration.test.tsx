import { describe, it } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// createPageLeaveBlocker creates nothing on the server; on the client the effect that follows an
// accessor must be transparent, or every later sibling misses its hydration id (#1181).
const imports = `import { createSignal } from "solid-js";
import { createPageLeaveBlocker } from "@solid-primitives/page-utilities";`;

const cases: [string, string][] = [
  ["createPageLeaveBlocker()", `createPageLeaveBlocker();`],
  ["createPageLeaveBlocker(false)", `createPageLeaveBlocker(false);`],
  ["createPageLeaveBlocker(accessor)", `createPageLeaveBlocker(() => true);`],
  [
    "createPageLeaveBlocker(signal)",
    `const [dirty] = createSignal(false); createPageLeaveBlocker(dirty);`,
  ],
];

describe("page-utilities hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});
