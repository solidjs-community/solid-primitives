import { describe, it } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// createEventListener creates nothing on the server and a transparent effect on the client, so
// it takes no hydration id on either side (#1181).
const imports = `import { createSignal } from "solid-js";
import {
  createEventListener,
  createEventListenerMap,
  createEventSignal,
  eventListener,
  WindowEventListener,
  DocumentEventListener,
} from "@solid-primitives/event-listener";`;

const cases: [string, string, string?][] = [
  [
    "createEventListener with an accessor target",
    `createEventListener(() => undefined, "click", () => {});`,
  ],
  [
    "createEventListener with a plain ref",
    `let el!: HTMLButtonElement; createEventListener(() => el, "click", () => {});`,
    `<button ref={el}>b</button>`,
  ],
  [
    "createEventListener with a plain target",
    `createEventListener(typeof document === "undefined" ? undefined : document, "click", () => {});`,
  ],
  [
    "createEventListenerMap",
    `createEventListenerMap(() => undefined, { click: () => {}, keydown: () => {} });`,
  ],
  ["createEventSignal", `createEventSignal(() => undefined, "click");`],
  [
    "eventListener (legacy target + accessor form)",
    `eventListener(typeof document === "undefined" ? (undefined as any) : document, () => ["click", () => {}]);`,
  ],
  [
    "eventListener (ref factory)",
    `const ref = eventListener(["click", () => {}]);`,
    `<button ref={ref}>b</button>`,
  ],
  [
    "WindowEventListener and DocumentEventListener",
    ``,
    `<WindowEventListener onClick={() => {}} /><DocumentEventListener onKeyDown={() => {}} />`,
  ],
  [
    "WindowEventListener with a reactive handler",
    `const [handler] = createSignal<() => void>(() => () => {});`,
    `<WindowEventListener onClick={handler()} />`,
  ],
];

describe("event-listener hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup, body) =>
    expectPrimitiveHydrates({ imports, setup, body }, import.meta.dirname),
  );
});
