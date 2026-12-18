import { afterEach, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";
import { renderHydrationRoundTrip } from "../../../scripts/test-utils/hydration-harness.ts";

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

  // An auto-started timer starts at the server's idle state (`false`) and begins in onSettled,
  // so interactive readers see `true` immediately while late boundaries claim `false` and replay.
  it("an auto-started createPausableTimer holds the invariant", async () => {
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
    await expectInvariant(report, { server: "false", live: "true" });
  });

  it("dynamically mounted createPausableTimer starts immediately active while a boundary is still pending", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, createSignal, isHydrating, Loading, Show, untrack } from "solid-js";
import { createPausableTimer } from "@solid-primitives/timer";
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
function Dynamic() {
  const timer = createPausableTimer(() => {}, 5000);
  g.__timer = timer;
  g.__dynSetup = [isHydrating(), untrack(timer.isActive)];
  return <b id="dyn">{String(timer.isActive())}</b>;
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
      expect(stream.pending()).toBe(1);
      (stream.container.querySelector("#open") as HTMLButtonElement).click();
      flush();
      expect(g.__dynSetup).toEqual([false, true]);
      expect(stream.container.querySelector("#dyn")!.textContent).toBe("true");
      await stream.deliver();
      expect(stream.container.querySelector("#slow")!.textContent).toBe("S");
      expect(stream.consoleMessages).toEqual([]);
    } finally {
      delete g.__dynSetup;
      stream.cleanup();
    }
  });

  // If a hydrating component is disposed before its onSettled runs, autoStart must never fire.
  it("createPausableTimer disposed before hydration settles does not start or fire", async () => {
    const g = globalThis as any;
    g.__fired = 0;
    const result = await renderHydrationRoundTrip(
      `import { createRoot, isHydrating, untrack } from "solid-js";
import { createPausableTimer } from "@solid-primitives/timer";
const g = globalThis as any;
export default function App() {
  createRoot(
    dispose => {
      const timer = createPausableTimer(() => { g.__fired++; }, 5);
      if (typeof document !== "undefined")
        g.__disposedTimer = { hydrating: isHydrating(), activeBeforeDispose: untrack(timer.isActive), timer };
      dispose();
    },
    { transparent: true },
  );
  return <p id="ok">ok</p>;
}`,
      import.meta.dirname,
    );
    try {
      expect(result.consoleMessages).toEqual([]);
      expect(g.__disposedTimer.hydrating).toBe(true);
      expect(g.__disposedTimer.activeBeforeDispose).toBe(false);
      await new Promise(r => setTimeout(r, 30));
      expect(g.__disposedTimer.timer.isActive()).toBe(false);
      expect(g.__fired).toBe(0);
    } finally {
      delete g.__fired;
      delete g.__disposedTimer;
      result.cleanup();
    }
  });
});
