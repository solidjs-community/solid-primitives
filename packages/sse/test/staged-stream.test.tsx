import { describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
  type ReaderVariant,
} from "../../../scripts/test-utils/reader-scenario.ts";

// jsdom has no EventSource: each fixture passes a `source` factory (ignored by the server stub)
// returning a stub handle that stays CONNECTING, and records it so the test can open it or
// deliver a message while both boundaries are pending.
const module = `import { NotReadyError } from "solid-js";
import { createSSE, createSSEStream } from "@solid-primitives/sse";
const sseGlobal = globalThis as any;
sseGlobal.__sseHandles = [];
const source = (_url: string, options: any) => {
  const handle = Object.assign(new EventTarget(), { readyState: 0, close() {} });
  sseGlobal.__sseHandles.push({ handle, options });
  return [handle, () => {}] as const;
};
const orPending = (read: () => unknown) => () => {
  try {
    return read();
  } catch (e) {
    return e instanceof NotReadyError ? "pending" : "error";
  }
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

    it(`createSSEStream, after a message (setup read: ${setupRead})`, async () => {
      const report = await run({
        setup: shared("orPending(data)", `createSSEStream("/events", { source })`).replace(
          "const sse =",
          "const data =",
        ),
        setupRead,
        makeLive: send,
      });
      await check(report, setupRead, { server: "pending", live: "live" });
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

  // Created in a module-level root, a message is a write after hydration started, so it reaches
  // claiming readers as Solid's snapshot and replays.
  it("createSSE from a module-level root, data after a message", async () => {
    const report = await run({
      module: `import { createRoot } from "solid-js";
const sse = createRoot(() => createSSE("/events", { source, initialValue: "init" }));`,
      setup: `const read = sse.data;
  const makeLateRead = () => sse.data;`,
      setupRead: false,
      makeLive: send,
    });
    await expectInvariant(report, { server: "init", live: "live" });
  });

  // Created before hydrate() (a module-level root), nothing tells a reader served CLOSED that
  // its claim is over until hydration ends, which waits for every streamed boundary: while they
  // are pending, the shell's text and boundary `a` keep CLOSED (a click reads CONNECTING).
  // Pinned; a per-reader view is tracked in #1199.
  it("pinned: createSSE from a module-level root, readyState switches only once the page has hydrated", async () => {
    const report = await run({
      module: `import { createRoot } from "solid-js";
const sse = createRoot(() => createSSE("/events", { source, initialValue: "init" }));`,
      setup: `const read = sse.readyState;
  const makeLateRead = () => sse.readyState;`,
      setupRead: false,
    });
    expect(report.consoleMessages).toEqual([]);
    expect(report.shell).toEqual({
      reusedServerNode: true,
      textWhilePending: "2",
      clickWhilePending: "0",
    });
    expect(report.a.reads).toEqual([[true, "2"]]);
    expect(report.a.textAfterResume).toBe("2");
    expect(report.b.reads[0]).toEqual([true, "2"]);
    expect(report.b.textAfterResume).toBe("0");
    expect(report.final).toEqual({ shell: "0", a: "0", b: "0", click: "0" });
  });
});
