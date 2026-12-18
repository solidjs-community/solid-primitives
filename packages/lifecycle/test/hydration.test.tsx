import { describe, it, expect, afterEach } from "vitest";
import { affects, createRoot, flush } from "solid-js";
import { createIsMounted } from "../src/index.ts";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";
import { expectInvariant, runReaderScenario } from "../../../scripts/test-utils/reader-scenario.ts";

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

  it("createIsMounted called inside createTrackedEffect while hydrating works without warnings", async () => {
    const g = globalThis as any;
    result = await renderHydrationRoundTrip(
      `import { createTrackedEffect, isHydrating } from "solid-js";
import { createIsMounted } from "@solid-primitives/lifecycle";
const g = globalThis as any;
g.__seen = [];
export default function App() {
  let mounted: (() => boolean) | undefined;
  createTrackedEffect(() => {
    mounted ??= createIsMounted();
    if (typeof document !== "undefined") g.__seen.push([isHydrating(), mounted()]);
  });
  return <p id="ok">ok</p>;
}`,
      import.meta.dirname,
    );
    try {
      flush();
      expect(result.consoleMessages).toEqual([]);
      expect(g.__seen).toEqual([
        [true, false],
        [false, true],
      ]);
    } finally {
      delete g.__seen;
    }
  });

  it("createIsMounted holds the staged-stream value invariant per boundary", async () => {
    const report = await runReaderScenario(
      {
        module: `import { createIsMounted } from "@solid-primitives/lifecycle";`,
        setup: `const read = createIsMounted();
  const makeLateRead = () => createIsMounted();`,
        setupRead: true,
      },
      import.meta.dirname,
    );
    await expectInvariant(report, { server: "false", live: "true" });
  });

  it("createIsMounted returns a real Solid signal accepted by affects()", () => {
    createRoot(dispose => {
      const mounted = createIsMounted();
      expect(() => affects(mounted)).not.toThrow();
      dispose();
    });
  });
});
