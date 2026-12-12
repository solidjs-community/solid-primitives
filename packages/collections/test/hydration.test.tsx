import { afterEach, describe, expect, it } from "vitest";
import { createSignal, flush, refresh } from "solid-js";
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
  delete (globalThis as any).__set;
  delete (globalThis as any).__trace;
});

const text = (id: string) => result!.container.querySelector(`#${id}`)?.textContent;
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0));
  flush();
};

function expectHydrated(): void {
  expect(result!.consoleMessages).toEqual([]);
  const main = result!.serverNodes.find(node => node.nodeName === "MAIN");
  expect(main).toBeDefined();
  expect(result!.container.querySelector("main")).toBe(main);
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

  it("adopts the server's async set and tracks it after hydration", async () => {
    result = await renderHydrationRoundTrip(
      `
import { Loading } from "solid-js";
import { isServer } from "@solidjs/web";
import { createReactiveSet } from "@solid-primitives/collections";
export default function App() {
  const set = createReactiveSet(async () => {
    await Promise.resolve();
    return new Set(isServer ? ["server"] : ["client"]);
  });
  if (!isServer) globalThis.__set = set;
  return (
    <main>
      <Loading fallback={<i>loading</i>}>
        <b id="value">{String(set.has("server"))}</b>
        <b id="size">{set.size}</b>
      </Loading>
      <span id="after">after</span>
    </main>
  );
}
`,
      cwd,
      { stream: true },
    );
    await settle();
    expectHydrated();
    expect([text("value"), text("size")]).toEqual(["true", "1"]);

    (globalThis as any).__set.add("extra");
    flush();
    expect(text("size")).toBe("2");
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

  it("tracks draft generator dependencies while adopting the server value", async () => {
    const [value, setValue] = createSignal(10);
    (globalThis as any).__trace = { value };
    result = await renderHydrationRoundTrip(
      app(`async function* (draft) {
        yield draft.set("v", isServer ? 7 : globalThis.__trace.value());
      }`),
      cwd,
      { stream: true },
    );
    await settle();
    expectHydrated();
    expect(text("value")).toBe("7");
    setValue(13);
    flush();
    await settle();
    expect(text("value")).toBe("13");
  });

  it("closes a generator opened only to trace dependencies", async () => {
    const trace = { opened: 0, closed: 0 };
    (globalThis as any).__trace = trace;
    result = await renderHydrationRoundTrip(
      app(`async function* () {
        if (!isServer) globalThis.__trace.opened++;
        try {
          yield new Map([["v", 7]]);
        } finally {
          if (!isServer) globalThis.__trace.closed++;
        }
      }`),
      cwd,
      { stream: true },
    );
    await settle();
    expectHydrated();
    expect(trace).toEqual({ opened: 1, closed: 1 });
  });

  it("keeps a discarded generator rejection out of the adopted stream", async () => {
    result = await renderHydrationRoundTrip(
      app(`async function* (draft) {
        if (!isServer) throw new Error("discarded trace");
        yield draft.set("v", 7);
      }`),
      cwd,
      { stream: true },
    );
    await settle();
    expectHydrated();
    expect(text("value")).toBe("7");
  });

  it("does not open a lazy async iterable just to trace dependencies", async () => {
    const trace = { opened: 0 };
    (globalThis as any).__trace = trace;
    result = await renderHydrationRoundTrip(
      app(`draft => ({
        [Symbol.asyncIterator]() {
          if (!isServer) globalThis.__trace.opened++;
          return (async function* () { yield draft.set("v", 7); })();
        }
      })`),
      cwd,
      { stream: true },
    );
    await settle();
    expectHydrated();
    expect(text("value")).toBe("7");
    expect(trace.opened).toBe(0);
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
