import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";

const original = window.matchMedia;
beforeAll(() => {
  window.matchMedia = ((query: string) =>
    Object.assign(new EventTarget(), { query, media: query, matches: true })) as any;
});
afterEach(() => {
  vi.unstubAllGlobals();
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

  it("usePrefersDark per boundary", async () => {
    const frames = stubAnimationFrames();
    const stream = await renderStagedStream(
      `import { createMemo, isHydrating, Loading, untrack } from "solid-js";
import { usePrefersDark } from "@solid-primitives/media";
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
g.__refs = {};
g.__setup = {};
function Late(props: { id: string; ready: string }) {
  const dark = usePrefersDark();
  g.__setup[props.id] = [isHydrating(), untrack(dark)];
  return <b id={props.id} ref={el => (g.__refs[props.id] = el)}>{String(dark())}</b>;
}
export default function App() {
  const dark = usePrefersDark();
  const a = createMemo(async () => wait(30, "A"));
  const b = createMemo(async () => wait(300, "B"));
  return (
    <div>
      <b id="shell" ref={el => (g.__refs.shell = el)}>{String(dark())}</b>
      <Loading fallback={<i>a…</i>}><i>{a()}</i><Late id="a" ready={a()} /></Loading>
      <Loading fallback={<i>b…</i>}><i>{b()}</i><Late id="b" ready={b()} /></Loading>
    </div>
  );
}`,
      import.meta.dirname,
    );
    expect(stream.chunks.length).toBe(4);
    await stream.hydrateShell();
    const g = globalThis as any;
    try {
      const shellNode = stream.container.querySelector("#shell");
      expect(g.__refs.shell).toBe(shellNode);
      expect(shellNode!.textContent).toBe("false");
      await frames.flush();
      flush();
      expect(shellNode!.textContent).toBe("true");

      let serverA: Element | null = null;
      await stream.deliver(() => (serverA = document.getElementById("a")));
      expect(g.__setup.a).toEqual([true, false]);
      expect(g.__refs.a).toBe(serverA);
      expect(document.getElementById("a")!.textContent).toBe("false");
      await frames.flush();
      flush();
      expect(document.getElementById("a")!.textContent).toBe("true");

      let serverB: Element | null = null;
      await stream.deliver(() => (serverB = document.getElementById("b")));
      expect(g.__setup.b).toEqual([true, false]);
      expect(g.__refs.b).toBe(serverB);
      expect(document.getElementById("b")!.textContent).toBe("false");
      await frames.flush();
      flush();
      expect(document.getElementById("b")!.textContent).toBe("true");

      expect(stream.consoleMessages).toEqual([]);
    } finally {
      delete g.__refs;
      delete g.__setup;
      stream.cleanup();
    }
  });
});
