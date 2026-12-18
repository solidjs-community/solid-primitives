import { describe, expect, it } from "vitest";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";

// Served to an interactive shell and two streamed boundaries, against a real, staged stream
// (scripts/test-utils/reader-scenario.ts). Tracked reads hold the invariant. A boundary
// component that also reads the value untracked in its body (setup) makes Solid discard the
// claimed server DOM and render that boundary again, silently, with the right values (pinned;
// see #1199).
const check = async (report: ReaderReport, setupRead: boolean) => {
  if (!setupRead) return expectInvariant(report, { server: "undefined", live: "42" });
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe("42");
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, "undefined"]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe("42");
  }
};

describe("hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false])
    it(`createWorkerQuery (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createWorkerQuery } from "@solid-primitives/workers";`,
          setup: `const q = createWorkerQuery(() => new Promise<number>(r => ((globalThis as any).__resolveQuery = () => r(42))));
  const read = q;
  const makeLateRead = () => q;`,
          setupRead,
          makeLive: async () => {
            (globalThis as any).__resolveQuery?.();
            delete (globalThis as any).__resolveQuery;
            await new Promise(r => setTimeout(r, 0));
          },
        },
        import.meta.dirname,
      );
      await check(report, setupRead);
    });
});
