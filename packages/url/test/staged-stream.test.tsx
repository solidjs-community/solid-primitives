import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";

// A request URL never carries the #hash, so the server renders the location without it. Add one
// once the shell hydrated, so the client value differs while both boundaries are pending. Tests
// share a worker (isolate: false), so restore the URL afterwards.
const originalHref = location.href;
const serverHref = new URL("/?q=1", location.origin).href;
beforeEach(() => history.replaceState(null, "", "/?q=1"));
afterAll(() => history.replaceState(null, "", originalHref));

const SERVER = `|${serverHref}`;
const LIVE = `#live|${serverHref}#live`;

const run = (setup: string, setupRead: boolean) =>
  runReaderScenario(
    {
      module: `import { createLocationState, type LocationState } from "@solid-primitives/url";
const FALLBACK = ${JSON.stringify(serverHref)};
const show = ([state]: [LocationState, unknown]) => () => \`\${state.hash}|\${state.href}\`;`,
      setup,
      setupRead,
      makeLive: () => {
        history.replaceState(null, "", "/?q=1#live");
        flush();
      },
    },
    import.meta.dirname,
  );

// Served to an interactive shell and two streamed boundaries, against a real, staged stream
// (scripts/test-utils/reader-scenario.ts). Tracked reads hold the invariant: the shell reads the
// live `hash`/`href` while both boundaries are still pending. A boundary component that also
// reads the value untracked in its body (setup) makes Solid discard the claimed server DOM and
// render that boundary again, silently, with the right values (pinned; see #1199).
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

describe("url hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false])
    it(`createLocationState hash/href (setup read: ${setupRead})`, async () => {
      const report = await run(
        `const read = show(createLocationState(FALLBACK));
  const makeLateRead = () => read;`,
        setupRead,
      );
      await check(report, setupRead);
    });

  // Pinned: a boundary that creates its own createLocationState after the hash changed never
  // sees the location change, so a reader served the hash-less location during its claim re-runs
  // only once the whole page has hydrated (the hydration-end tracker). Boundary `a` keeps the
  // server's value while `b` is pending. The page-wide settled() gate behaved the same here;
  // #1199 tracks a per-claim signal. It isn't stuck: every reader is live at the end.
  for (const setupRead of [true, false])
    it(`pinned: a boundary's own createLocationState waits for the page (setup read: ${setupRead})`, async () => {
      const report = await run(
        `const read = show(createLocationState(FALLBACK));
  const makeLateRead = () => show(createLocationState(FALLBACK));`,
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
