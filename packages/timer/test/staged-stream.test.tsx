import { afterEach, describe, expect, it } from "vitest";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";

afterEach(() => {
  (globalThis as any).__timer?.stop();
  delete (globalThis as any).__timer;
});

// `createPausableTimer().isActive()` read by an interactive shell and two streamed boundaries,
// against a real, staged stream (scripts/test-utils/reader-scenario.ts). The server renders an
// idle timer (`false`).
describe("timer hydration value invariant (staged stream)", () => {
  // The timer is started from the shell while both boundaries are pending. Tracked reads hold the
  // invariant. A boundary component that also reads the value untracked in its body (setup)
  // makes Solid discard the claimed server DOM and render that boundary again, silently, with the
  // right values (pinned; see #1199).
  const check = async (report: ReaderReport, setupRead: boolean) => {
    if (!setupRead) return expectInvariant(report, { server: "false", live: "true" });
    expect(report.consoleMessages).toEqual([]);
    expect(report.shell.textWhilePending).toBe("true");
    for (const name of ["a", "b"] as const) {
      expect(report[name].reads[0]).toEqual([true, "false"]);
      expect(report[name].reusedServerNode).toBe(false);
      expect(report[name].textAfterResume).toBe("true");
    }
  };
  for (const setupRead of [true, false])
    it(`createPausableTimer started from the shell (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createPausableTimer } from "@solid-primitives/timer";`,
          setup: `const timer = createPausableTimer(() => {}, 5000, { autoStart: false });
  if (typeof document !== "undefined") (globalThis as any).__timer = timer;
  const read = () => String(timer.isActive());
  const makeLateRead = () => read;`,
          setupRead,
          makeLive: () => (globalThis as any).__timer.start(),
        },
        import.meta.dirname,
      );
      await check(report, setupRead);
    });

  // Pinned: an auto-started timer is already running when the shell claims its DOM, and nothing
  // changes after that claim, so the shell's rendered text keeps the server's `false` until the
  // whole page has hydrated (its reader re-runs at hydration end). Reads made after the claim (the
  // click handler) see the live value. Showing the live value once the shell's own claim
  // finished needs a per-claim signal from Solid (#1199).
  it("pinned: an auto-started timer's shell text waits for hydration end", async () => {
    const report = await runReaderScenario(
      {
        module: `import { createPausableTimer } from "@solid-primitives/timer";`,
        setup: `const timer = createPausableTimer(() => {}, 5000);
  if (typeof document !== "undefined") (globalThis as any).__timer = timer;
  const read = () => String(timer.isActive());
  const makeLateRead = () => read;`,
        setupRead: false,
      },
      import.meta.dirname,
    );
    expect(report.consoleMessages).toEqual([]);
    expect(report.shell).toEqual({
      reusedServerNode: true,
      textWhilePending: "false",
      clickWhilePending: "true",
    });
    expect(report.a.reads[0]).toEqual([true, "false"]);
    expect(report.a.textAfterResume).toBe("false");
    expect(report.b.reads[0]).toEqual([true, "false"]);
    expect(report.b.textAfterResume).toBe("true");
    expect(report.final).toEqual({ shell: "true", a: "true", b: "true", click: "true" });
  });
});
