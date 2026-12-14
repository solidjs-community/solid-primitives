import { describe, it, expect, afterEach } from "vitest";
import { flush } from "solid-js";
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

describe("createConnectRef hydration", () => {
  it("keeps hydration ids aligned", () =>
    expectAligned(
      app(
        `import { createConnectRef } from "@solid-primitives/lifecycle";`,
        `const ref = createConnectRef(() => {});`,
        "div",
      ),
    ));
});

const imports = `import { createMemo, Show, flush } from "solid-js";
import { createIsMounted, isHydrated } from "@solid-primitives/lifecycle";`;

// The server stubs create no reactive nodes; on the client the settle hook is transparent (#1181).
describe("lifecycle hydration: values read during render", () => {
  it("createIsMounted reads false while hydrating, then true", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const isMounted = createIsMounted();`,
        body: `<b id="value">{String(isMounted())}</b>`,
        inspect: container => {
          flush();
          expect(container.querySelector("#value")!.textContent).toBe("true");
        },
      },
      import.meta.dirname,
    ));

  it("isHydrated in a memo that also creates JSX", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const content = createMemo(() => (isHydrated() ? <span id="in">client</span> : <span id="in">server</span>));`,
        body: `<div id="value">{content()}</div>`,
        inspect: container => {
          flush();
          expect(container.querySelector("#in")!.textContent).toBe("client");
        },
      },
      import.meta.dirname,
    ));

  it("isHydrated in <Show when>", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: ``,
        body: `<Show when={isHydrated()} fallback={<b id="value">server</b>}><b id="value">client</b></Show>`,
        inspect: container => {
          flush();
          expect(container.querySelector("#value")!.textContent).toBe("client");
        },
      },
      import.meta.dirname,
    ));
});
