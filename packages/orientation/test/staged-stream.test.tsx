import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { affects, createRoot, flush } from "solid-js";
import { createOrientation } from "../src/index.ts";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";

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

  // A boundary that creates its own createOrientation starts at the server defaults and syncs
  // to the live orientation in onSettled, without waiting for other pending boundaries.
  for (const setupRead of [true, false])
    it(`a boundary's own createOrientation holds the invariant (setup read: ${setupRead})`, async () => {
      const report = await run(
        `const read = show(createOrientation());
  const makeLateRead = () => show(createOrientation());`,
        setupRead,
      );
      await expectInvariant(report, { server: SERVER, live: LIVE });
    });

  // Dynamically mounting a client-only branch while another streamed boundary is still pending
  // (`isHydrationInProgress() === true`, `isHydrating() === false`) starts immediately live.
  it("dynamically mounted createOrientation starts immediately live while a boundary is still pending", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, createSignal, isHydrating, Loading, Show, untrack } from "solid-js";
import { createOrientation } from "@solid-primitives/orientation";
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
function Dynamic() {
  const o = createOrientation();
  g.__dynSetup = [isHydrating(), \`\${untrack(o.angle)},\${untrack(o.type)}\`];
  return <b id="dyn">{\`\${o.angle()},\${o.type()}\`}</b>;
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
      rotate();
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

  it("createOrientation accessors are real Solid sources accepted by affects()", () => {
    createRoot(dispose => {
      const o = createOrientation();
      expect(() => affects(o.angle)).not.toThrow();
      expect(() => affects(o.type)).not.toThrow();
      dispose();
    });
  });
});
