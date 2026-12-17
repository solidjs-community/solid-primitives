import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";

const original = (globalThis as any).IntersectionObserver;
beforeAll(() => {
  (globalThis as any).IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  };
});
afterAll(() => {
  (globalThis as any).IntersectionObserver = original;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const module = `import { createInfiniteScroll } from "@solid-primitives/pagination";`;
const create = `createInfiniteScroll(() => new Promise<number[]>(() => {}))`;

// `createInfiniteScroll` without an explicit `initialPageCount` renders no pages on the server and
// requests the first page in the browser, in the frame after the pass that hydrated it. Read by an
// interactive shell and two streamed boundaries, against a real, staged stream
// (scripts/test-utils/reader-scenario.ts). Tracked reads hold the invariant. A boundary component
// that also reads the value untracked in its body (setup) makes Solid discard the claimed server
// DOM and render that boundary again, silently, with the right values (pinned; see #1199).
const check = async (report: ReaderReport, setupRead: boolean) => {
  if (!setupRead) return expectInvariant(report, { server: "0", live: "1" });
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe("1");
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, "0"]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe("1");
  }
};

describe("pagination hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false]) {
    for (const [what, read] of [
      ["pageCount", "String(pageCount())"],
      ["pages().length", "String(pages().length)"],
    ])
      it(`createInfiniteScroll's ${what} (setup read: ${setupRead})`, async () => {
        const frames = stubAnimationFrames();
        const report = await runReaderScenario(
          {
            module,
            setup: `const [pages, , { pageCount }] = ${create};
  const read = () => ${read};
  const makeLateRead = () => read;`,
            setupRead,
            // The frame after the shell hydrated.
            makeLive: async () => {
              await frames.flush();
              flush();
            },
          },
          import.meta.dirname,
        );
        await check(report, setupRead);
      });

    // An infinite scroll created inside a streamed boundary claims with the server's zero pages
    // and requests its first page in the frame after its boundary resumed, without waiting for
    // the later boundary. (Frames run as macrotasks here, so each one runs inside the harness's
    // wait after the boundary is delivered.)
    it(`an infinite scroll created in each boundary (setup read: ${setupRead})`, async () => {
      vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
        setTimeout(() => cb(performance.now())),
      );
      vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
      const report = await runReaderScenario(
        {
          module,
          setup: `const read = () => "shell";
  const makeLateRead = () => {
    const [, , { pageCount }] = ${create};
    return () => String(pageCount());
  };`,
          setupRead,
        },
        import.meta.dirname,
      );
      expect(report.consoleMessages).toEqual([]);
      for (const name of ["a", "b"] as const) {
        expect(report[name].reusedServerNode).toBe(true);
        if (setupRead) expect(report[name].setupRead).toEqual([true, "0"]);
        expect(report[name].reads[0]).toEqual([true, "0"]);
        expect(report[name].textAfterResume).toBe("1");
      }
      expect(report.final).toEqual({ shell: "shell", a: "1", b: "1", click: "shell" });
    });
  }
});
