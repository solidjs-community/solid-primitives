import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// jsdom has no IntersectionObserver. Install a recording stub (so tests can fire it after
// hydration); vitest runs files in one worker (isolate: false), so restore the previous one after.
const observers: { callback: IntersectionObserverCallback; elements: Element[] }[] = [];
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

const reportAllVisible = () => {
  for (const o of observers) {
    const entries = o.elements.map(target => ({ target, isIntersecting: true }) as any);
    if (entries.length) o.callback(entries, o as any);
  }
  flush();
};
afterAll(() => {
  (globalThis as any).IntersectionObserver = original;
});

const imports = `import {
  createIntersectionObserver,
  createViewportObserver,
  createVisibilityObserver,
} from "@solid-primitives/intersection-observer";`;

// Every overload: the server returns a stub and creates no reactive nodes; the client's effects
// are transparent (#1181).
const cases: [string, string][] = [
  ["createIntersectionObserver", `createIntersectionObserver(() => [], {});`],
  [
    "createIntersectionObserver with accessor options",
    `createIntersectionObserver(() => [], () => ({}));`,
  ],
  ["createViewportObserver()", `createViewportObserver();`],
  ["createViewportObserver(options)", `createViewportObserver({ threshold: 0 });`],
  ["createViewportObserver(elements, callback)", `createViewportObserver([], () => {});`],
  ["createViewportObserver(accessor, options)", `createViewportObserver(() => [], {});`],
  ["createVisibilityObserver with an accessor", `createVisibilityObserver(() => undefined);`],
];

describe("intersection-observer hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});

// The server stubs report "not visible"; while hydrating, the client must render the same, not
// suspend into a <Loading> fallback (which would leave the server-rendered content unclaimed).
describe("intersection-observer hydration: values read during render", () => {
  it("createVisibilityObserver reads false, as on the server", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { Loading, Show, createSignal } from "solid-js";\n${imports}`,
        setup: `const [el, setEl] = createSignal<HTMLDivElement>();
  const visible = createVisibilityObserver(el);
  (globalThis as any).__ioVisible = visible;`,
        body: `<div ref={setEl}>target</div>
      <Loading fallback={<i id="fallback">loading</i>}>
        <Show when={visible()} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>
      </Loading>`,
        inspect: container => {
          expect(container.querySelector("#fallback")).toBeNull();
          expect(container.querySelector("#value")!.textContent).toBe("hidden");
          // Read while hydrating, so it keeps the server's `false` until the first observation.
          const visible = (globalThis as any).__ioVisible as () => boolean;
          delete (globalThis as any).__ioVisible;
          expect(visible()).toBe(false);
          reportAllVisible();
          expect(container.querySelector("#value")!.textContent).toBe("visible");
          expect(visible()).toBe(true);
        },
      },
      import.meta.dirname,
    ));

  it("createIntersectionObserver's isVisible reads false, as on the server", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { Loading, Show, createSignal } from "solid-js";\n${imports}`,
        setup: `const [els, setEls] = createSignal<Element[]>([]);
  let el: HTMLDivElement | undefined;
  const [, isVisible] = createIntersectionObserver(els);
  (globalThis as any).__ioIsVisible = isVisible;`,
        body: `<div ref={e => { el = e; setEls([e]); }}>target</div>
      <Loading fallback={<i id="fallback">loading</i>}>
        <Show when={!!el && isVisible(el)} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>
      </Loading>`,
        inspect: container => {
          expect(container.querySelector("#fallback")).toBeNull();
          expect(container.querySelector("#value")!.textContent).toBe("hidden");
          const isVisible = (globalThis as any).__ioIsVisible as (el: Element) => boolean;
          delete (globalThis as any).__ioIsVisible;

          // Another element's report re-runs the hydrated reader; it must keep the server's value
          // rather than flip to pending (and swap in the fallback).
          const other = document.createElement("div");
          expect(isVisible(other)).toBe(false);
          observers.at(-1)!.callback([{ target: other, isIntersecting: true } as any], {} as any);
          flush();
          expect(container.querySelector("#fallback")).toBeNull();
          expect(container.querySelector("#value")!.textContent).toBe("hidden");

          // Read before the element was first reported, the value must still update after.
          reportAllVisible();
          expect(container.querySelector("#value")!.textContent).toBe("visible");
        },
      },
      import.meta.dirname,
    ));

  // Server-rendered apps may read isVisible without <Loading> (the server and hydrating client both
  // read `false`). Neither hydration settling nor another element's report may flip that reader to
  // pending before its element is reported.
  it("isVisible keeps the server's value until the element is reported", async () => {
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => errors.push(e.error);
    window.addEventListener("error", onError);
    try {
      await expectPrimitiveHydrates(
        {
          imports: `import { Show, createSignal } from "solid-js";\n${imports}`,
          setup: `const [els, setEls] = createSignal<Element[]>([]);
  let el: HTMLDivElement | undefined;
  const [, isVisible] = createIntersectionObserver(els);
  const read = () => {
    try {
      return !!el && isVisible(el);
    } catch (e) {
      (globalThis as any).__ioReaderThrew = true;
      throw e;
    }
  };`,
          body: `<div ref={e => { el = e; setEls([e]); }}>target</div>
      <Show when={read()} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>`,
          inspect: container => {
            expect((globalThis as any).__ioReaderThrew).toBeUndefined();
            expect(container.querySelector("#value")!.textContent).toBe("hidden");
            // Another element's report re-runs the reader, which must still read `false`.
            const other = document.createElement("div");
            observers.at(-1)!.callback([{ target: other, isIntersecting: true } as any], {} as any);
            flush();
            expect(container.querySelector("#value")!.textContent).toBe("hidden");
            expect((globalThis as any).__ioReaderThrew).toBeUndefined();
            reportAllVisible();
            expect(container.querySelector("#value")!.textContent).toBe("visible");
          },
        },
        import.meta.dirname,
      );
    } finally {
      window.removeEventListener("error", onError);
      delete (globalThis as any).__ioReaderThrew;
    }
    expect(errors).toEqual([]);
  });

  // An interactive reader updates as soon as the observer reports, even while another boundary
  // keeps hydration in progress (`holdHydration` stands in for a pending streamed boundary).
  const held = (fixture: { imports: string; setup: string; body: string }) => async () => {
    try {
      await expectPrimitiveHydrates(
        {
          imports: `import { Show, createSignal, sharedConfig } from "solid-js";\n${fixture.imports}`,
          setup: `(globalThis as any).__releaseHydration = (sharedConfig as any).holdHydration?.();
  ${fixture.setup}`,
          body: fixture.body,
          inspect: container => {
            reportAllVisible();
            expect(container.querySelector("#value")!.textContent).toBe("visible");
            (globalThis as any).__releaseHydration();
            delete (globalThis as any).__releaseHydration;
            flush();
            expect(container.querySelector("#value")!.textContent).toBe("visible");
          },
        },
        import.meta.dirname,
      );
    } finally {
      // Never leave hydration held for the rest of the worker (isolate: false).
      (globalThis as any).__releaseHydration?.();
      delete (globalThis as any).__releaseHydration;
    }
  };

  it(
    "isVisible updates an interactive reader while another boundary is pending",
    held({
      imports,
      setup: `const [els, setEls] = createSignal<Element[]>([]);
  let el: HTMLDivElement | undefined;
  const [, isVisible] = createIntersectionObserver(els);`,
      body: `<div ref={e => { el = e; setEls([e]); }}>target</div>
      <Show when={!!el && isVisible(el)} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>`,
    }),
  );

  it(
    "createVisibilityObserver updates an interactive reader while another boundary is pending",
    held({
      imports,
      setup: `const [el, setEl] = createSignal<HTMLDivElement>();
  const visible = createVisibilityObserver(el);`,
      body: `<div ref={setEl}>target</div>
      <Show when={visible()} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>`,
    }),
  );
});
