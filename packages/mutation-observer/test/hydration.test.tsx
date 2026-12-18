import { describe, it, expect, afterEach } from "vitest";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";

// A client-side owner created in the factory needs a matching server owner, or the hydration
// ids of everything after it shift and later elements miss their server-rendered twins.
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

describe("mutation observer hydration", () => {
  it("mutationObserver() keeps hydration ids aligned", () =>
    expectAligned(
      app(
        `import { mutationObserver } from "@solid-primitives/mutation-observer";`,
        `const ref = mutationObserver({ childList: true }, () => {});`,
        "div",
      ),
    ));
  it("createMutationObserver() keeps hydration ids aligned", () =>
    expectAligned(
      app(
        `import { createMutationObserver } from "@solid-primitives/mutation-observer";`,
        `const [ref] = createMutationObserver([], { childList: true }, () => {});`,
        "div",
      ),
    ));
});

const imports = `import { isServer } from "@solidjs/web";
import { createMutationObserver, mutationObserver } from "@solid-primitives/mutation-observer";`;

// The server creates no reactive nodes; the client's settle hook is transparent (#1181).
const cases: [string, string][] = [
  [
    "createMutationObserver(nodes, options, callback)",
    `createMutationObserver([], { childList: true }, () => {});`,
  ],
  [
    "createMutationObserver(accessor, options, callback)",
    `createMutationObserver(() => [], { childList: true }, () => {});`,
  ],
  [
    "createMutationObserver(pairs, callback)",
    `createMutationObserver(() => [], () => {});
  createMutationObserver([], () => {});`,
  ],
  ["mutationObserver (ref factory)", `mutationObserver({ childList: true }, () => {});`],
  // As another primitive would after its own `if (isServer) return` guard: the client-only call
  // must take no hydration id the server never took.
  [
    "createMutationObserver on a client-only path",
    `if (!isServer) createMutationObserver([], { childList: true }, () => {});`,
  ],
];

describe("mutation observer hydration: every overload", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );

  it("observes the hydrated element through the add ref", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [add, { instance }] = createMutationObserver([], { childList: true }, () => {});
  (globalThis as any).__moInstance = instance;`,
        body: `<div id="target" ref={add}>box</div>`,
        inspect: container => {
          const instance = (globalThis as any).__moInstance as MutationObserver;
          delete (globalThis as any).__moInstance;
          container.querySelector("#target")!.append(document.createElement("i"));
          expect(instance.takeRecords()).toHaveLength(1);
        },
      },
      import.meta.dirname,
    ));
});
