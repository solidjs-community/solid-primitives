import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";

// The server renders the defaults (0, "portrait-primary"). Rotate the stubbed screen once the
// shell hydrated, so the client value differs while both boundaries are pending. Tests share a
// worker (isolate: false), so restore the previous descriptor afterwards.
const descriptor = Object.getOwnPropertyDescriptor(screen, "orientation");
const orientation = Object.assign(new EventTarget(), { angle: 0, type: "portrait-primary" });
beforeAll(() => {
  Object.defineProperty(screen, "orientation", { get: () => orientation, configurable: true });
});
afterAll(() => {
  if (descriptor) Object.defineProperty(screen, "orientation", descriptor);
  else delete (screen as any).orientation;
});
beforeEach(() => {
  orientation.angle = 0;
  orientation.type = "portrait-primary";
});

const SERVER = "0,portrait-primary";
const LIVE = "90,landscape-primary";
const rotate = () => {
  orientation.angle = 90;
  orientation.type = "landscape-primary";
  orientation.dispatchEvent(new Event("change"));
  flush();
};

const run = (setup: string, setupRead: boolean) =>
  runReaderScenario(
    {
      module: `import { createOrientation } from "@solid-primitives/orientation";
const show = (o: ReturnType<typeof createOrientation>) => () => \`\${o.angle()},\${o.type()}\`;`,
      setup,
      setupRead,
      makeLive: rotate,
    },
    import.meta.dirname,
  );

// Served to an interactive shell and two streamed boundaries, against a real, staged stream
// (scripts/test-utils/reader-scenario.ts). Tracked reads hold the invariant: the shell reads the
// live orientation while both boundaries are still pending. A boundary component that also reads
// the value untracked in its body (setup) makes Solid discard the claimed server DOM and render
// that boundary again, silently, with the right values (pinned; see #1199).
const check = async (report: ReaderReport, setupRead: boolean) => {
  if (!setupRead) return expectInvariant(report, { server: SERVER, live: LIVE });
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe(LIVE);
  expect(report.shell.clickWhilePending).toBe(LIVE);
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, SERVER]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe(LIVE);
  }
  expect(report.final).toEqual({ shell: LIVE, a: LIVE, b: LIVE, click: LIVE });
};

describe("orientation hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false])
    it(`createOrientation (setup read: ${setupRead})`, async () => {
      const report = await run(
        `const read = show(createOrientation());
  const makeLateRead = () => read;`,
        setupRead,
      );
      await check(report, setupRead);
    });

  // Pinned: a boundary that creates its own createOrientation after the rotation never sees the
  // value change, so a reader served the defaults during its claim re-runs only once the whole
  // page has hydrated (the hydration-end tracker). Boundary `a` keeps the server's defaults while
  // `b` is pending. The page-wide settled() gate behaved the same here; #1199 tracks a per-claim
  // signal. It isn't stuck: every reader is live at the end.
  for (const setupRead of [true, false])
    it(`pinned: a boundary's own createOrientation waits for the page (setup read: ${setupRead})`, async () => {
      const report = await run(
        `const read = show(createOrientation());
  const makeLateRead = () => show(createOrientation());`,
        setupRead,
      );
      expect(report.consoleMessages).toEqual([]);
      expect(report.shell).toEqual({
        reusedServerNode: true,
        textWhilePending: LIVE,
        clickWhilePending: LIVE,
      });
      expect(report.a.reusedServerNode).toBe(true);
      expect(report.a.reads).toEqual([[true, SERVER]]);
      expect(report.a.textAfterResume).toBe(SERVER);
      expect(report.b.reusedServerNode).toBe(true);
      expect(report.b.reads).toEqual([
        [true, SERVER],
        [false, LIVE],
      ]);
      expect(report.b.textAfterResume).toBe(LIVE);
      expect(report.final).toEqual({ shell: LIVE, a: LIVE, b: LIVE, click: LIVE });
    });
});
