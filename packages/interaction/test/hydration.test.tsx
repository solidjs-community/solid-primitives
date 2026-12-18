import { describe, it } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// createInertOthers and createInteractOutside create nothing on the server, and only transparent
// effects on the client; createHideOutside creates the same effect on both sides. Either way the
// hydration ids of later elements line up (#1181).
const imports = `import { createSignal } from "solid-js";
import {
  createHideOutside,
  createInertOthers,
  createInteractOutside,
} from "@solid-primitives/interaction";`;

const cases: [string, string, string?][] = [
  ["createInertOthers with null targets, disabled", `createInertOthers(null, false);`],
  [
    "createInertOthers with a ref signal",
    `const [el, setEl] = createSignal<HTMLElement>();
  createInertOthers(el, true);`,
    `<div ref={setEl} role="dialog">dialog</div>`,
  ],
  [
    "createInteractOutside with a ref signal",
    `const [el, setEl] = createSignal<HTMLElement>();
  createInteractOutside({ onInteractOutside: () => {} }, el);`,
    `<div ref={setEl}>popover</div>`,
  ],
  [
    "createHideOutside with a ref signal",
    `const [el, setEl] = createSignal<HTMLElement>();
  createHideOutside({ targets: () => (el() ? [el()!] : []) });`,
    `<div ref={setEl}>dialog</div>`,
  ],
];

describe("interaction hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup, body) =>
    expectPrimitiveHydrates({ imports, setup, body }, import.meta.dirname),
  );
});
