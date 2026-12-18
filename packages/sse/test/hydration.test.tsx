import { describe, expect, it } from "vitest";
import { flush, untrack } from "solid-js";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
} from "../../../scripts/test-utils/hydration-harness.ts";

// jsdom has no EventSource, so the fixtures pass a `source` factory (ignored by the server stub)
// returning a stub handle that stays CONNECTING. `__sseSend` lets a fixture deliver a message
// synchronously, i.e. before hydration has settled.
const imports = `import { Loading } from "solid-js";
import { createSSE, createSSEStream } from "@solid-primitives/sse";
const source = (_url: string, options: { onMessage?: (e: MessageEvent) => void }) => {
  const handle = Object.assign(new EventTarget(), { readyState: 0, close() {} });
  (globalThis as any).__sseSend = (data: string) =>
    options.onMessage?.(new MessageEvent("message", { data }));
  return [handle, () => {}] as const;
};`;

const take = <T,>(key: string): T => {
  const value = (globalThis as any)[key] as T;
  delete (globalThis as any)[key];
  return value;
};

// The server returns stubs and creates no reactive nodes; on the client every node created after
// the isServer guard is transparent, so hydration ids line up (#1181).
const cases: [string, string, string][] = [
  [
    "createSSE with a static url and initialValue",
    `const sse = createSSE("/events", { source, initialValue: "init" });`,
    `<b id="v">{sse.data()}</b>`,
  ],
  [
    "createSSE with an accessor url and initialValue",
    `const sse = createSSE(() => "/events", { source, initialValue: "init" });`,
    `<b id="v">{sse.data()}</b>`,
  ],
  // Without initialValue `data` is pending on both sides; it isn't read here because a <Loading>
  // boundary that never resolves fails the harness's console check even with no primitive in it.
  [
    "createSSE without initialValue",
    `const sse = createSSE(() => "/events", { source });`,
    `<b id="v">{sse.readyState()}</b>`,
  ],
  ["createSSEStream with a static url", `createSSEStream("/events", { source });`, ""],
  ["createSSEStream with an accessor url", `createSSEStream(() => "/events", { source });`, ""],
];

describe("sse hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup, body) =>
    expectPrimitiveHydrates({ imports, setup, body }, import.meta.dirname),
  );
});

// Solid doesn't patch text that differs while hydrating, so reads during hydration must return
// what the server rendered (readyState CLOSED, data = initialValue), then the live values.
describe("sse hydration: values read during render", () => {
  it("createSSE serves the server's readyState and data until hydration settles", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const sse = createSSE("/events", { source, initialValue: "init" });
  (globalThis as any).__sse = sse;
  (globalThis as any).__sseHydrating = [sse.readyState(), sse.data()];`,
        body: `<b id="v">{sse.readyState()}/{sse.data()}</b>`,
        inspect: container => {
          const sse = take<{ readyState: () => number; data: () => string }>("__sse");
          expect(take<unknown[]>("__sseHydrating")).toEqual([2, "init"]);
          flush();
          expect(container.querySelector("#v")!.textContent).toBe("0/init");
          const send = take<(data: string) => void>("__sseSend");
          send("live");
          flush();
          expect(container.querySelector("#v")!.textContent).toBe("0/live");
          expect(untrack(sse.readyState)).toBe(0);
          expect(untrack(sse.data)).toBe("live");
        },
      },
      import.meta.dirname,
    ));

  it("createSSEStream stays pending while hydrating, then reads the live value", async () => {
    const result = await renderHydrationRoundTrip(
      `import { NotReadyError, untrack } from "solid-js";
${imports}
export default function App() {
  const data = createSSEStream("/events", { source });
  (globalThis as any).__sseData = data;
  let hydrating = "value";
  try { untrack(data); } catch (e) { hydrating = e instanceof NotReadyError ? "pending" : "error"; }
  (globalThis as any).__sseHydrating = hydrating;
  return <p id="hydration-sibling" ref={el => (el.dataset.hydrated = "yes")}>after</p>;
}`,
      import.meta.dirname,
    );
    try {
      expect(result.consoleMessages).toEqual([]);
      expect(
        result.container.querySelector<HTMLElement>("#hydration-sibling")!.dataset.hydrated,
      ).toBe("yes");
      const data = take<() => string>("__sseData");
      expect(take<string>("__sseHydrating")).toBe("pending");
      const send = take<(data: string) => void>("__sseSend");
      send("live");
      await new Promise(resolve => setTimeout(resolve, 0));
      flush();
      expect(untrack(data)).toBe("live");
    } finally {
      result.cleanup();
    }
  });
});
