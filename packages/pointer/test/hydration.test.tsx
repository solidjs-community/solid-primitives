import { describe, it } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// The server creates no reactive nodes for these primitives; on the client every node they
// create (through createEventListener) is transparent, so hydration ids line up (#1181).
const imports = `import {
  createPointerListeners,
  createPerPointerListeners,
  createPointerPosition,
  createPointerList,
  pointerPosition,
  pointerHover,
} from "@solid-primitives/pointer";`;

const cases: [string, string][] = [
  ["createPointerListeners with one handler", `createPointerListeners({ onDown: () => {} });`],
  [
    "createPointerListeners with an accessor target and capture handlers",
    `createPointerListeners({ target: () => undefined, onDown: () => {}, onUp: () => {}, onGotCapture: () => {}, onLostCapture: () => {} });`,
  ],
  [
    "createPerPointerListeners",
    `createPerPointerListeners({ onEnter: () => {}, onDown: () => {} });`,
  ],
  ["createPointerPosition", `createPointerPosition();`],
  ["createPointerList", `createPointerList();`],
  ["pointerPosition (ref factory)", `pointerPosition(() => {});`],
  ["pointerHover (ref factory)", `pointerHover(() => {});`],
];

describe("pointer hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});
