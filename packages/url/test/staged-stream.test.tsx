import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";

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

  // A boundary that creates its own createLocationState starts at the hash-less server location
  // and syncs the full window.location in onSettled, without waiting for other pending boundaries.
  for (const setupRead of [true, false]) {
    it(`a boundary's own createLocationState holds the invariant (setup read: ${setupRead})`, async () => {
      const report = await run(
        `const read = show(createLocationState(FALLBACK));
  const makeLateRead = () => show(createLocationState(FALLBACK));`,
        setupRead,
      );
      await expectInvariant(report, { server: SERVER, live: LIVE });
    });

    it(`useSharedLocationState per boundary holds the invariant (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { setLocationFallback, useSharedLocationState, type LocationState } from "@solid-primitives/url";
setLocationFallback(${JSON.stringify(serverHref)});
const show = ([state]: [LocationState, unknown]) => () => \`\${state.hash}|\${state.href}\`;`,
          setup: `const read = show(useSharedLocationState());
  const makeLateRead = () => show(useSharedLocationState());`,
          setupRead,
          makeLive: () => {
            history.replaceState(null, "", "/?q=1#live");
            flush();
          },
        },
        import.meta.dirname,
      );
      await expectInvariant(report, { server: SERVER, live: LIVE });
    });
  }

  it("dynamically mounted createLocationState starts immediately live while a boundary is still pending", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, createSignal, isHydrating, Loading, Show, untrack } from "solid-js";
import { createLocationState } from "@solid-primitives/url";
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const FALLBACK = ${JSON.stringify(serverHref)};
const g = globalThis as any;
function Dynamic() {
  const [state] = createLocationState(FALLBACK);
  g.__dynSetup = [isHydrating(), untrack(() => \`\${state.hash}|\${state.href}\`)];
  return <b id="dyn">{\`\${state.hash}|\${state.href}\`}</b>;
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
      history.replaceState(null, "", "/?q=1#live");
      expect(stream.pending()).toBe(1);
      (stream.container.querySelector("#open") as HTMLButtonElement).click();
      flush();
      expect(g.__dynSetup).toEqual([false, LIVE]);
      expect(stream.container.querySelector("#dyn")!.textContent).toBe(LIVE);
      await stream.deliver();
      expect(stream.container.querySelector("#slow")!.textContent).toBe("S");
      expect(stream.consoleMessages).toEqual([]);
    } finally {
      delete g.__dynSetup;
      stream.cleanup();
    }
  });
});
