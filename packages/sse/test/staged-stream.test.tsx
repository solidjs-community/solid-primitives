import { describe, expect, it } from "vitest";
import { affects, createRoot, flush } from "solid-js";
import { createSSE } from "../src/index.ts";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
  type ReaderVariant,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";
import { renderHydrationRoundTrip } from "../../../scripts/test-utils/hydration-harness.ts";

// jsdom has no EventSource: each fixture passes a `source` factory (ignored by the server stub)
// returning a stub handle that stays CONNECTING, and records it so the test can open it or
// deliver a message while both boundaries are pending.
const module = `import { createSSE } from "@solid-primitives/sse";
const sseGlobal = globalThis as any;
sseGlobal.__sseHandles = [];
const source = (_url: string, options: any) => {
  const handle = Object.assign(new EventTarget(), { readyState: 0, close() {} });
  sseGlobal.__sseHandles.push({ handle, options });
  return [handle, () => {}] as const;
};`;

const handles = () =>
  (globalThis as any).__sseHandles as { handle: { readyState: number }; options: any }[];
const open = () => {
  for (const { handle, options } of handles()) {
    handle.readyState = 1;
    options.onOpen?.(new Event("open"));
  }
  flush();
};
const send = () => {
  for (const { options } of handles())
    options.onMessage?.(new MessageEvent("message", { data: "live" }));
  flush();
};

const run = (variant: Omit<ReaderVariant, "module"> & { module?: string }) =>
  runReaderScenario(
    { ...variant, module: `${module}\n${variant.module ?? ""}` },
    import.meta.dirname,
  );

// An untracked read in a late boundary's component body makes Solid discard the claimed DOM and
// render the boundary again (right values, no warning). Pinned; see #1199.
const check = async (
  report: ReaderReport,
  setupRead: boolean,
  values: { server: string; live: string },
) => {
  if (!setupRead) return expectInvariant(report, values);
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe(values.live);
  expect(report.shell.clickWhilePending).toBe(values.live);
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, values.server]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe(values.live);
  }
};

const shared = (
  accessor: string,
  create = `createSSE("/events", { source, initialValue: "init" })`,
) =>
  `const sse = ${create};
  const read = ${accessor};
  const makeLateRead = () => ${accessor};`;

// Served to an interactive shell and two streamed boundaries, against a real, staged stream
// (scripts/test-utils/reader-scenario.ts). The server stub renders readyState CLOSED (2) and
// `initialValue`, or pending.
describe("sse hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false]) {
    // CONNECTING (0) differs from the server's CLOSED before anything happens.
    it(`createSSE readyState, still connecting (setup read: ${setupRead})`, async () => {
      const report = await run({ setup: shared("sse.readyState"), setupRead });
      await check(report, setupRead, { server: "2", live: "0" });
    });

    it(`createSSE readyState, opened (setup read: ${setupRead})`, async () => {
      const report = await run({ setup: shared("sse.readyState"), setupRead, makeLive: open });
      await check(report, setupRead, { server: "2", live: "1" });
    });

    it(`createSSE data, after a message (setup read: ${setupRead})`, async () => {
      const report = await run({ setup: shared("sse.data"), setupRead, makeLive: send });
      await check(report, setupRead, { server: "init", live: "live" });
    });

    // Created in each boundary, readyState switches once that boundary's claim ends.
    it(`createSSE per boundary, readyState (setup read: ${setupRead})`, async () => {
      const report = await run({
        setup: `const sse = createSSE("/events", { source, initialValue: "init" });
  const read = sse.readyState;
  const makeLateRead = () => createSSE("/late", { source, initialValue: "init" }).readyState;`,
        setupRead,
      });
      await expectInvariant(report, { server: "2", live: "0" });
    });
  }

  it("dynamically mounted createSSE starts immediately connecting while a boundary is still pending", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, createSignal, isHydrating, Loading, Show, untrack } from "solid-js";
${module}
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
function Dynamic() {
  const sse = createSSE("/dyn", { source, initialValue: "init" });
  g.__dynSetup = [isHydrating(), untrack(sse.readyState)];
  return <b id="dyn">{sse.readyState()}</b>;
}
export default function App() {
  const [open, setOpen] = createSignal(false);
  const slow = createMemo(async () => wait(200, "S"));
  return (
    <div>
      <button id="open" onClick={() => setOpen(true)}>open</button>
      <Show when={open()}><Dynamic /></Show>
      <Loading fallback={<i>slow…</i>}><span id="slow">{slow()}</span></Loading>
    </div>
  );
}`,
      import.meta.dirname,
    );
    await stream.hydrateShell();
    const g = globalThis as any;
    try {
      expect(stream.pending()).toBe(1);
      (stream.container.querySelector("#open") as HTMLButtonElement).click();
      flush();
      expect(g.__dynSetup).toEqual([false, 0]);
      expect(stream.container.querySelector("#dyn")!.textContent).toBe("0");
      await stream.deliver();
      expect(stream.container.querySelector("#slow")!.textContent).toBe("S");
      expect(stream.consoleMessages).toEqual([]);
    } finally {
      delete g.__dynSetup;
      delete g.__sseHandles;
      stream.cleanup();
    }
  });

  // If a hydrating component is disposed before its onSettled runs, no connection is opened.
  it("createSSE disposed before hydration settles does not open a connection", async () => {
    const g = globalThis as any;
    const result = await renderHydrationRoundTrip(
      `import { createRoot, isHydrating } from "solid-js";
${module}
const g = globalThis as any;
export default function App() {
  createRoot(
    dispose => {
      if (typeof document !== "undefined") g.__hydratingBeforeDispose = isHydrating();
      createSSE("/never", { source, initialValue: "init" });
      dispose();
    },
    { transparent: true },
  );
  return <p id="ok">ok</p>;
}`,
      import.meta.dirname,
    );
    try {
      expect(result.consoleMessages).toEqual([]);
      expect(g.__hydratingBeforeDispose).toBe(true);
      expect(handles().length).toBe(0);
    } finally {
      delete g.__hydratingBeforeDispose;
      delete g.__sseHandles;
      result.cleanup();
    }
  });

  it("createSSE accessors are real Solid sources accepted by affects()", () => {
    createRoot(dispose => {
      const sse = createSSE("/events", {
        initialValue: "init",
        source: () => [Object.assign(new EventTarget(), { readyState: 0, close() {} }), () => {}],
      });
      expect(() => affects(sse.data)).not.toThrow();
      expect(() => affects(sse.readyState)).not.toThrow();
      expect(() => affects(sse.source)).not.toThrow();
      dispose();
    });
  });
});
