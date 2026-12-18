import { describe, expect, it } from "vitest";
import {
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";

// `createDateNow(false)`'s time, read by an interactive shell and by two streamed boundaries,
// against a real, staged stream (scripts/test-utils/reader-scenario.ts). The server and the
// client each take their own `new Date()`, so the values aren't fixed: the checks compare the
// rendered text with what the reader returns. `now` is refreshed once the hydration pass that
// created it settles; `letTimePass` makes sure the refresh reads a later millisecond than the
// hydrating client did (the primitive retries a millisecond later otherwise).
const module = `import { createDateNow } from "@solid-primitives/date";
const letTimePass = () => {
  const t = Date.now();
  while (Date.now() - t < 2);
};`;

// The shell shows the client's time while both boundaries are pending, and each boundary
// claims the server's text, then shows the client's time once its claim is over.
const expectLive = (report: ReaderReport, reusedServerNodes = true) => {
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.reusedServerNode).toBe(true);
  expect(report.shell.textWhilePending).toBe(report.shell.clickWhilePending);
  expect(report.shell.textWhilePending).not.toBe(report.serverText);
  for (const name of ["a", "b"] as const) {
    const b = report[name];
    expect(b.reusedServerNode, `${name}: server node reused`).toBe(reusedServerNodes);
    expect(b.reads[0]![0], `${name}: first read while claiming`).toBe(true);
    expect(b.textAfterResume, `${name}: text once its claim finished`).toBe(b.reads.at(-1)![1]);
    expect(b.textAfterResume).toBe(report.final[name]);
  }
  expect(report.final.shell).toBe(report.final.click);
};

describe("date hydration value invariant (staged stream)", () => {
  it("one createDateNow shared by the shell and the boundaries holds it", async () => {
    const report = await runReaderScenario(
      {
        module,
        setup: `const [now] = createDateNow(false);
  letTimePass();
  const read = () => now().getTime();
  const makeLateRead = () => () => now().getTime();`,
        setupRead: false,
      },
      import.meta.dirname,
    );
    expectLive(report);
    // Shared, the boundaries show the same time as the shell.
    expect(report.a.textAfterResume).toBe(report.final.click);
    expect(report.b.textAfterResume).toBe(report.final.click);
  });

  // An untracked read in a late boundary's component body makes Solid discard the claimed DOM
  // and render the boundary again (right values, no warning). Pinned; see #1199.
  it("pinned: a shared createDateNow with an untracked setup read re-renders the late boundaries", async () => {
    const report = await runReaderScenario(
      {
        module,
        setup: `const [now] = createDateNow(false);
  letTimePass();
  const read = () => now().getTime();
  const makeLateRead = () => () => now().getTime();`,
      },
      import.meta.dirname,
    );
    expectLive(report, false);
  });

  // Created in each boundary, `now` is refreshed once that boundary's claim ends, while the
  // later one is still streaming.
  for (const setupRead of [true, false])
    it(`a createDateNow per boundary holds it (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module,
          setup: `const [now] = createDateNow(false);
  letTimePass();
  const read = () => now().getTime();
  const makeLateRead = () => {
    const [m] = createDateNow(false);
    letTimePass();
    return () => m().getTime();
  };`,
          setupRead,
        },
        import.meta.dirname,
      );
      expectLive(report);
      for (const name of ["a", "b"] as const) expect(report[name].reads.length).toBe(2);
    });

  // Created before hydrate() (a module-level root), nothing refreshes `now` after hydration:
  // the page keeps the server's time for good with updates disabled (as before #1181). Pinned;
  // see #1199.
  it("pinned: a createDateNow from a module-level root keeps the server's time", async () => {
    const report = await runReaderScenario(
      {
        module: `import { createRoot } from "solid-js";
${module}
const [now] = createRoot(() => createDateNow(false));`,
        setup: `const read = () => now().getTime();
  const makeLateRead = () => () => now().getTime();`,
        setupRead: false,
      },
      import.meta.dirname,
    );
    expect(report.consoleMessages).toEqual([]);
    expect(report.shell.textWhilePending).toBe(report.serverText);
    expect(report.shell.clickWhilePending).not.toBe(report.serverText);
    expect(report.final.shell).toBe(report.serverText);
    expect(report.final.click).not.toBe(report.serverText);
  });
});
