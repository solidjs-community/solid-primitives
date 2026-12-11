import { afterEach, describe, expect, it } from "vitest";
import { flush, refresh } from "solid-js";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";

// The server half imports the built package: run `pnpm build` before trusting these.
const cwd = import.meta.dirname + "/..";

// `compute` is spliced into each fixture; the client copy is exposed on globalThis.
const app = (compute: string, options = "{}") => `
import { Loading } from "solid-js";
import { isServer } from "@solidjs/web";
import { createReactiveMap } from "@solid-primitives/collections";
export default function App() {
  const map = createReactiveMap(${compute}, ${options});
  if (!isServer) globalThis.__map = map;
  return (
    <main>
      <Loading fallback={<i>loading</i>}>
        <b id="value">{map.get("v")}</b>
        <b id="size">{map.size}</b>
      </Loading>
      <span id="after">after</span>
    </main>
  );
}
`;

let result: HydrationRoundTripResult | undefined;
afterEach(() => {
  result?.cleanup();
  result = undefined;
  delete (globalThis as any).__map;
});

const text = (id: string) => result!.container.querySelector(`#${id}`)?.textContent;
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0));
  flush();
};

function expectHydrated(): void {
  expect(result!.consoleMessages).toEqual([]);
  expect(result!.container.firstChild).toBe(result!.serverNodes[0]);
}

describe("collections hydration", () => {
  it("hydrates a static map", async () => {
    result = await renderHydrationRoundTrip(
      `
import { createReactiveMap } from "@solid-primitives/collections";
export default function App() {
  const map = createReactiveMap([["v", 1], ["w", 2]]);
  return <main><b id="value">{map.get("v")}</b><b id="size">{map.size}</b><span id="after">after</span></main>;
}
`,
      cwd,
    );
    expectHydrated();
    expect([text("value"), text("size"), text("after")]).toEqual(["1", "2", "after"]);
  });

  it("adopts the server's async value without recomputing", async () => {
    result = await renderHydrationRoundTrip(
      app(`async () => {
        await Promise.resolve();
        return new Map([["v", isServer ? 7 : 99]]);
      }`),
      cwd,
      { stream: true },
    );
    await settle();
    expectHydrated();
    // Solid traces the compute on the client for its dependencies but keeps the server's value.
    expect([text("value"), text("size")]).toEqual(["7", "1"]);

    refresh((globalThis as any).__map);
    await settle();
    expect(text("value")).toBe("99");
  });

  it("computes on the client with ssrSource: client", async () => {
    result = await renderHydrationRoundTrip(
      app(
        `async () => new Map([["v", 99]])`,
        `{ ssrSource: "client", loadingValue: new Map([["v", -1]]) }`,
      ),
      cwd,
      { stream: true },
    );
    expect(result.html).toContain(">-1<");
    await settle();
    expectHydrated();
    expect(text("value")).toBe("99");
  });

  it("adopts the first server yield of a hybrid iterable, then continues on the client", async () => {
    result = await renderHydrationRoundTrip(
      app(
        `async function* () {
          yield new Map([["v", 7]]);
          if (isServer) return;
          await new Promise(resolve => setTimeout(resolve, 0));
          yield new Map([["v", 13], ["w", 0]]);
        }`,
        `{ ssrSource: "hybrid" }`,
      ),
      cwd,
      { stream: true },
    );
    expectHydrated();
    expect(text("value")).toBe("7");
    await settle();
    expect([text("value"), text("size")]).toEqual(["13", "2"]);
  });
});
