import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";

let observers: { callback: IntersectionObserverCallback; elements: Element[] }[] = [];
const original = (globalThis as any).IntersectionObserver;

beforeAll(() => {
  (globalThis as any).IntersectionObserver = class {
    elements: Element[] = [];
    constructor(public callback: IntersectionObserverCallback) {
      observers.push(this);
    }
    observe(el: Element) {
      this.elements.push(el);
    }
    unobserve(el: Element) {
      this.elements = this.elements.filter(e => e !== el);
    }
    disconnect() {
      this.elements = [];
    }
    takeRecords() {
      return [];
    }
  };
});
beforeEach(() => {
  observers = [];
});
afterAll(() => {
  (globalThis as any).IntersectionObserver = original;
});

const reportAllVisible = () => {
  for (const o of observers) {
    const entries = o.elements.map(target => ({ target, isIntersecting: true }) as any);
    if (entries.length) o.callback(entries, o as any);
  }
  flush();
};

const check = async (report: ReaderReport, setupRead: boolean) => {
  if (!setupRead) return expectInvariant(report, { server: "false", live: "true" });
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe("true");
  expect(report.shell.clickWhilePending).toBe("true");
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, "false"]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe("true");
  }
  expect(report.final).toEqual({ shell: "true", a: "true", b: "true", click: "true" });
};

describe("intersection-observer hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false]) {
    it(`createVisibilityObserver shared across shell and boundaries (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createVisibilityObserver } from "@solid-primitives/intersection-observer";
const probe = typeof document === "undefined" ? undefined : document.createElement("div");`,
          setup: `const visible = createVisibilityObserver(() => probe);
  const read = visible;
  const makeLateRead = () => visible;`,
          setupRead,
          makeLive: reportAllVisible,
        },
        import.meta.dirname,
      );
      await check(report, setupRead);
    });

    it(`createIntersectionObserver isVisible shared across shell and boundaries (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createIntersectionObserver } from "@solid-primitives/intersection-observer";
const probe = typeof document === "undefined" ? undefined : document.createElement("div");`,
          setup: `const [, isVisible] = createIntersectionObserver(() => (probe ? [probe] : []));
  const read = () => (probe ? isVisible(probe) : false);
  const makeLateRead = () => read;`,
          setupRead,
          makeLive: reportAllVisible,
        },
        import.meta.dirname,
      );
      await check(report, setupRead);
    });
  }

  // Each streamed <Loading> boundary creates its own observer and binds a ref element inside
  // <Show when={!!el && isVisible(el)}>: must claim the server's `hidden` branch without
  // suspending and then transition to `visible` when the observer reports.
  it("a streamed boundary creating its own createIntersectionObserver hydrates <Show> cleanly", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, createSignal, Loading, Show } from "solid-js";
import { createIntersectionObserver } from "@solid-primitives/intersection-observer";
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
function Boundary(props: { id: string; ready: string }) {
  const [els, setEls] = createSignal<Element[]>([]);
  let el: HTMLDivElement | undefined;
  const [, isVisible] = createIntersectionObserver(els);
  return (
    <section id={props.id}>
      <div ref={e => { el = e; setEls([e]); }}>{props.ready}</div>
      <Loading fallback={<i class="fallback">loading</i>}>
        <Show when={!!el && isVisible(el)} fallback={<b class="status">hidden</b>}>
          <b class="status">visible</b>
        </Show>
      </Loading>
    </section>
  );
}
export default function App() {
  const a = createMemo(async () => wait(30, "A"));
  const b = createMemo(async () => wait(300, "B"));
  return (
    <div>
      <Loading fallback={<i>a…</i>}><Boundary id="a" ready={a()} /></Loading>
      <Loading fallback={<i>b…</i>}><Boundary id="b" ready={b()} /></Loading>
    </div>
  );
}`,
      import.meta.dirname,
    );
    await stream.hydrateShell();
    try {
      await stream.deliver(); // boundary a
      expect(stream.container.querySelector("#a .fallback")).toBeNull();
      expect(stream.container.querySelector("#a .status")!.textContent).toBe("hidden");
      reportAllVisible();
      expect(stream.container.querySelector("#a .status")!.textContent).toBe("visible");

      await stream.deliver(); // boundary b
      expect(stream.container.querySelector("#b .fallback")).toBeNull();
      expect(stream.container.querySelector("#b .status")!.textContent).toBe("hidden");
      reportAllVisible();
      expect(stream.container.querySelector("#b .status")!.textContent).toBe("visible");

      expect(stream.consoleMessages).toEqual([]);
    } finally {
      stream.cleanup();
    }
  });

  // Dynamically mounting an observer in a client-only branch while another boundary is still
  // streaming (`isHydrating() === false`) behaves like a pure client app: unobserved elements
  // throw NotReadyError (suspending into <Loading>) until IntersectionObserver reports.
  it("dynamically mounted createIntersectionObserver suspends while a boundary is still pending", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, createSignal, isHydrating, Loading, Show } from "solid-js";
import { createIntersectionObserver } from "@solid-primitives/intersection-observer";
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
function Dynamic() {
  const [els, setEls] = createSignal<Element[]>([]);
  let el: HTMLDivElement | undefined;
  g.__dynHydrating = isHydrating();
  const [, isVisible] = createIntersectionObserver(els);
  return (
    <section id="dyn">
      <div ref={e => { el = e; setEls([e]); }}>target</div>
      <Loading fallback={<i class="fallback">loading</i>}>
        <Show when={!!el && isVisible(el)} fallback={<b class="status">hidden</b>}>
          <b class="status">visible</b>
        </Show>
      </Loading>
    </section>
  );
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
      expect(g.__dynHydrating).toBe(false);
      expect(stream.container.querySelector("#dyn .fallback")!.textContent).toBe("loading");
      expect(stream.container.querySelector("#dyn .status")).toBeNull();
      reportAllVisible();
      expect(stream.container.querySelector("#dyn .fallback")).toBeNull();
      expect(stream.container.querySelector("#dyn .status")!.textContent).toBe("visible");
      await stream.deliver();
      expect(stream.container.querySelector("#slow")!.textContent).toBe("S");
      expect(stream.consoleMessages).toEqual([]);
    } finally {
      delete g.__dynHydrating;
      stream.cleanup();
    }
  });
});
