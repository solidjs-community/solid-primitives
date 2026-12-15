import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";

const original = window.matchMedia;
beforeAll(() => {
  window.matchMedia = ((query: string) =>
    Object.assign(new EventTarget(), { query, media: query, matches: true })) as any;
});
afterAll(() => {
  window.matchMedia = original;
});

// Served to an interactive shell and two streamed boundaries, against a real, staged stream
// (scripts/test-utils/reader-scenario.ts). Tracked reads hold the invariant. A boundary
// component that also reads the value untracked in its body (setup) makes Solid discard the
// claimed server DOM and render that boundary again, silently, with the right values (pinned;
// see #1199).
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

describe("hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false])
    it(`createBreakpoints (setup read: ${setupRead})`, async () => {
      const frames = stubAnimationFrames();
      const report = await runReaderScenario(
        {
          module: `import { createBreakpoints } from "@solid-primitives/media";`,
          setup: `const m = createBreakpoints({ sm: "640px", lg: "1024px" });
  const read = () => m.lg;
  const makeLateRead = () => read;`,
          setupRead,
          makeLive: async () => {
            await frames.flush();
            flush();
          },
        },
        import.meta.dirname,
      );
      await check(report, setupRead);
    });
});
