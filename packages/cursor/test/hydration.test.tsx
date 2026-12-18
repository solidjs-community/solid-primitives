import { describe, it, expect, afterEach } from "vitest";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
  expectPrimitiveHydrates,
} from "../../../scripts/test-utils/hydration-harness.ts";

// The client creates an effect in the factory that the server doesn't; unless it takes no
// hydration id (it's transparent), the ids of everything after it shift and later elements miss
// their server-rendered twins.
const app = (imports: string, setup: string, tag: string) => `
import { createUniqueId } from "solid-js";
${imports}
export default function App() {
  ${setup}
  const id = createUniqueId();
  return (
    <div>
      <${tag} id="a" ref={ref}>box</${tag}>
      <span id="uid">{id}</span>
    </div>
  );
}
`;

let result: HydrationRoundTripResult | undefined;
afterEach(() => {
  result?.cleanup();
  result = undefined;
});

async function expectAligned(source: string) {
  result = await renderHydrationRoundTrip(source, import.meta.dirname);
  const serverId = /id="uid">([^<]*)</.exec(result.html)?.[1];
  expect(result.container.querySelector("#uid")!.textContent).toBe(serverId);
  expect(result.consoleMessages).toEqual([]);
}

describe("cursorRef hydration", () => {
  it("keeps hydration ids aligned for later siblings", () =>
    expectAligned(
      app(
        `import { cursorRef } from "@solid-primitives/cursor";`,
        `const ref = cursorRef("pointer");`,
        "span",
      ),
    ));
});

// The server creates no reactive nodes for these; on the client their effects are transparent,
// so they take no hydration id either (#1181).
const imports = `import { createSignal } from "solid-js";
import {
  createElementCursor,
  createBodyCursor,
  createDragCursor,
  cursorRef,
} from "@solid-primitives/cursor";`;
// A plain element target: only the client has a document.
const element = `typeof document === "undefined" ? (undefined as any) : document.createElement("div")`;

const cases: [string, string][] = [
  [
    "createElementCursor with an accessor target",
    `const [el] = createSignal<HTMLElement>(); createElementCursor(el, "pointer");`,
  ],
  [
    "createElementCursor with an element target",
    `createElementCursor(${element}, () => "pointer");`,
  ],
  ["createBodyCursor", `createBodyCursor(() => "wait");`],
  [
    "createDragCursor with an accessor target",
    `const [el] = createSignal<HTMLElement>(); createDragCursor(el);`,
  ],
  ["createDragCursor with an element target", `createDragCursor(${element}, { grab: "move" });`],
  ["cursorRef with a static cursor", `const ref = cursorRef("pointer");`],
  ["cursorRef with an accessor", `const ref = cursorRef(() => "pointer");`],
];

describe("cursor hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );

  it("createElementCursor applies the cursor to a hydrated element", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [el, setEl] = createSignal<HTMLElement>(); createElementCursor(el, "help");`,
        body: `<span id="target" ref={setEl}>target</span>`,
        inspect: container => {
          const target = container.querySelector<HTMLElement>("#target")!;
          expect(target.style.getPropertyValue("cursor")).toBe("help");
        },
      },
      import.meta.dirname,
    ));
});
