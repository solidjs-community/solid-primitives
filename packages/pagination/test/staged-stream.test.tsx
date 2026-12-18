import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";
import { renderHydrationRoundTrip } from "../../../scripts/test-utils/hydration-harness.ts";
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

  it("dynamically mounted createInfiniteScroll starts immediately at pageCount 1 while a boundary is still pending", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, createSignal, isHydrating, Loading, Show, untrack } from "solid-js";
${module}
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
function Dynamic() {
  const [, , { pageCount }] = ${create};
  g.__dynSetup = [isHydrating(), untrack(pageCount)];
  return <b id="dyn">{pageCount()}</b>;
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
      expect(g.__dynSetup).toEqual([false, 1]);
      expect(stream.container.querySelector("#dyn")!.textContent).toBe("1");
      await stream.deliver();
      expect(stream.container.querySelector("#slow")!.textContent).toBe("S");
      expect(stream.consoleMessages).toEqual([]);
    } finally {
      delete g.__dynSetup;
      stream.cleanup();
    }
  });

  // If a hydrating component is disposed before its onSettled runs, fetcher must never be called.
  it("createInfiniteScroll disposed before hydration settles never calls fetcher", async () => {
    const g = globalThis as any;
    g.__fetchCalls = 0;
    const result = await renderHydrationRoundTrip(
      `import { createRoot, isHydrating } from "solid-js";
${module}
const g = globalThis as any;
export default function App() {
  createRoot(
    dispose => {
      if (typeof document !== "undefined") g.__hydratingBeforeDispose = isHydrating();
      createInfiniteScroll(() => {
        if (typeof document !== "undefined") g.__fetchCalls++;
        return Promise.resolve([1]);
      });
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
      expect(g.__hydratingBeforeDispose).toBe(true);
      expect(g.__fetchCalls).toBe(0);
    } finally {
      delete g.__hydratingBeforeDispose;
      delete g.__fetchCalls;
      result.cleanup();
    }
  });

  // Structural branching: <For each={pages()}> claims the server fallback and renders live pages
  // across the shell and streamed boundaries without shifting sibling hydration keys.
  it("<For each={pages()}> hydrates cleanly across shell and streamed boundaries", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, For, Loading } from "solid-js";
${module}
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
g.__sibs = {};
function List(props: { id: string }) {
  const [pages] = ${create};
  return (
    <section id={props.id}>
      <ul>
        <For each={pages()} fallback={<li class="empty">none</li>}>
          {(_p, i) => <li class="page">{i()}</li>}
        </For>
      </ul>
      <p id={"sib-" + props.id} ref={el => (g.__sibs[props.id] = el)}>after</p>
    </section>
  );
}
export default function App() {
  const a = createMemo(async () => wait(30, "A"));
  const b = createMemo(async () => wait(300, "B"));
  return (
    <div>
      <List id="shell" />
      <Loading fallback={<i>a…</i>}><i>{a()}</i><List id="a" /></Loading>
      <Loading fallback={<i>b…</i>}><i>{b()}</i><List id="b" /></Loading>
    </div>
  );
}`,
      import.meta.dirname,
    );
    const g = globalThis as any;
    expect(stream.chunks.length).toBe(4);
    await stream.hydrateShell();
    try {
      const shellSib = document.getElementById("sib-shell");
      expect(g.__sibs.shell).toBe(shellSib);
      flush();
      expect(
        [...stream.container.querySelectorAll("#shell .page")].map(n => n.textContent),
      ).toEqual(["0"]);

      for (const name of ["a", "b"] as const) {
        let serverSib: Element | null = null;
        await stream.deliver(() => (serverSib = document.getElementById(`sib-${name}`)));
        flush();
        expect(g.__sibs[name]).toBe(serverSib);
        expect(
          [...stream.container.querySelectorAll(`#${name} .page`)].map(n => n.textContent),
        ).toEqual(["0"]);
      }
      expect(stream.consoleMessages).toEqual([]);
    } finally {
      delete g.__sibs;
      stream.cleanup();
    }
  });
});
