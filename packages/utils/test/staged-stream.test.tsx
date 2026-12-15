import { describe, expect, it } from "vitest";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";

// Evidence for #1199: which ways of serving a server-rendered value hold the hydration value
// invariant against a real, staged stream (scripts/test-utils/reader-scenario.ts), using only
// Solid. "Pinned" tests assert a known failure as observed, so a change in Solid shows up here.

const MODULE = `import { createSignal, onSettled } from "solid-js";
import { isServer } from "@solidjs/web";
// The per-consumer view proposed in #1199: each consuming component creates its own, on both
// sides, and it switches to the live value once that component's hydration pass settles.
function createHydrationView<T>(live: () => T, fallback: T): () => T {
  const [ready, setReady] = createSignal(!isServer && !isHydrating());
  onSettled(() => { setReady(true); });
  return () => (ready() ? live() : fallback);
}
// Already live before hydrate() (a module-level source): true on the client, false on the server.
const [early, setEarly] = createSignal(false);
if (!isServer) setEarly(true);
// Goes live after the shell's hydration pass.
const [late, setLate] = createSignal(false);
if (!isServer) (globalThis as any).__goLive = () => setLate(true);`;

const goLive = () => {
  (globalThis as any).__goLive();
  delete (globalThis as any).__goLive;
};
const run = (setup: string, setupRead: boolean, makeLive?: () => void) =>
  runReaderScenario({ module: MODULE, setup, setupRead, makeLive }, import.meta.dirname);

const boundaryRerendered = (report: ReaderReport, live: string) => {
  // The claimed server DOM is discarded and the boundary rendered again from scratch, silently.
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe(live);
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, "false"]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe(live);
  }
};

describe("hydration value invariant: Solid patterns", () => {
  it.each([true, false])(
    "a per-consumer view over an already-live source holds it (setup read: %s)",
    async setupRead => {
      const report = await run(
        `const read = createHydrationView(early, false);
  const makeLateRead = () => createHydrationView(early, false);`,
        setupRead,
      );
      await expectInvariant(report, { server: "false", live: "true" });
    },
  );

  it.each([true, false])(
    "a per-consumer view over a source that goes live later holds it (setup read: %s)",
    async setupRead => {
      const report = await run(
        `const read = createHydrationView(late, false);
  const makeLateRead = () => createHydrationView(late, false);`,
        setupRead,
        goLive,
      );
      await expectInvariant(report, { server: "false", live: "true" });
    },
  );

  it("one view shared by every consumer holds it for tracked reads", async () => {
    // Its switch is a plain signal written after hydration started, so Solid serves claiming
    // readers its snapshot, like any plain signal.
    const report = await run(
      `const read = createHydrationView(early, false);
  const makeLateRead = () => read;`,
      false,
    );
    await expectInvariant(report, { server: "false", live: "true" });
  });

  it("pinned: with an untracked setup read, a shared view makes Solid re-render the boundary", async () => {
    // What a per-consumer view adds: its switch hasn't been written when the boundary claims.
    const report = await run(
      `const read = createHydrationView(early, false);
  const makeLateRead = () => read;`,
      true,
    );
    boundaryRerendered(report, "true");
  });

  it("a plain signal written after the shell's pass holds it for tracked reads", async () => {
    const report = await run(
      `const read = late;
  const makeLateRead = () => late;`,
      false,
      goLive,
    );
    await expectInvariant(report, { server: "false", live: "true" });
  });

  it("pinned: an untracked setup read of that signal makes Solid re-render the boundary", async () => {
    const report = await run(
      `const read = late;
  const makeLateRead = () => late;`,
      true,
      goLive,
    );
    boundaryRerendered(report, "true");
  });

  it("pinned: an already-live source read directly leaves the server's text in place", async () => {
    const report = await run(
      `const read = early;
  const makeLateRead = () => early;`,
      false,
    );
    expect(report.consoleMessages).toEqual([]);
    expect(report.a.reads[0]).toEqual([true, "true"]); // the claim reads the live value...
    expect(report.final).toEqual({ shell: "false", a: "false", b: "false", click: "true" }); // ...and the DOM never updates
    await expect(expectInvariant(report, { server: "false", live: "true" })).rejects.toThrow();
  });

  it("pinned: an isHydrating()-only gate never re-runs its readers", async () => {
    const report = await run(
      `const read = () => (isHydrating() ? false : late());
  const makeLateRead = () => read;`,
      false,
      goLive,
    );
    expect(report.final).toEqual({ shell: "false", a: "false", b: "false", click: "true" });
    await expect(expectInvariant(report, { server: "false", live: "true" })).rejects.toThrow();
  });

  it("the harness catches hydration-id drift (control)", async () => {
    // A client-only memo that isn't transparent takes an id the server never handed out.
    const report = await run(
      `if (!isServer) createMemo(() => 0);
  const read = () => false;
  const makeLateRead = () => read;`,
      false,
    );
    expect(report.consoleMessages.join("\n")).toMatch(/hydrat/i);
  });
});
