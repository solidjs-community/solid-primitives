import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { flush, NotReadyError } from "solid-js";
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

          // An element first read after hydration suspends, as in a client-only app.
          const other = document.createElement("div");
          expect(() => isVisible(other)).toThrow(NotReadyError);

          // Another element's report re-runs the hydrated reader; it must keep the server's value
          // rather than flip to pending (and swap in the fallback).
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

  // Created while hydrating but not read until afterwards: nothing was rendered from it, so it
  // suspends like in a client-only app instead of reporting the server's value forever.
  it("createVisibilityObserver first read after hydration suspends", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { createSignal } from "solid-js";\n${imports}`,
        setup: `const [el, setEl] = createSignal<HTMLDivElement>();
  (globalThis as any).__ioVisible = createVisibilityObserver(el);
  (globalThis as any).__ioIsVisible = createIntersectionObserver(() => (el() ? [el()!] : []))[1];`,
        body: `<div id="target" ref={setEl}>target</div>`,
        inspect: container => {
          const target = container.querySelector("#target")!;
          const visible = (globalThis as any).__ioVisible as () => boolean;
          const isVisible = (globalThis as any).__ioIsVisible as (el: Element) => boolean;
          delete (globalThis as any).__ioVisible;
          delete (globalThis as any).__ioIsVisible;
          expect(() => visible()).toThrow(NotReadyError);
          expect(() => isVisible(target)).toThrow(NotReadyError);
          reportAllVisible();
          expect(visible()).toBe(true);
          expect(isVisible(target)).toBe(true);
        },
      },
      import.meta.dirname,
    ));

  // A streamed <Loading> boundary can still be hydrating after the observer first reports. Until
  // hydration settles, reads must keep returning the server's `false`, then switch to the live
  // value. `holdHydration` keeps hydration in progress, as a pending boundary does.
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
            expect(container.querySelector("#value")!.textContent).toBe("hidden");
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
    "isVisible keeps the server's value until hydration settles, even once reported",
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
    "createVisibilityObserver keeps the server's value until hydration settles, even once reported",
    held({
      imports,
      setup: `const [el, setEl] = createSignal<HTMLDivElement>();
  const visible = createVisibilityObserver(el);`,
      body: `<div ref={setEl}>target</div>
      <Show when={visible()} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>`,
    }),
  );

  // An observer created outside hydration (a module-level root runs before hydrate()) has no
  // hydration to wait for, so its `createHydrationSettled()` is always true. Reads made while
  // hydrating must still return the server's `false`, then update on the observer's report.
  const moduleLevel = (moduleCode: string, body: string) => () =>
    expectPrimitiveHydrates(
      {
        imports: `import { Loading, Show, createRoot, createSignal } from "solid-js";
${imports}
${moduleCode}`,
        setup: ``,
        body: `${body}`,
        inspect: container => {
          expect(container.querySelector("#fallback")).toBeNull();
          expect(container.querySelector("#value")!.textContent).toBe("hidden");
          reportAllVisible();
          expect(container.querySelector("#value")!.textContent).toBe("visible");
        },
      },
      import.meta.dirname,
    );

  it(
    "isVisible of an observer created before hydration reads false while hydrating",
    moduleLevel(
      `const [els, setEls] = createSignal<Element[]>([]);
const [, isVisible] = createRoot(() => createIntersectionObserver(els));
let el: HTMLDivElement | undefined;`,
      `<div ref={e => { el = e; setEls([e]); }}>target</div>
      <Loading fallback={<i id="fallback">loading</i>}>
        <Show when={!!el && isVisible(el)} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>
      </Loading>`,
    ),
  );

  it(
    "createVisibilityObserver created before hydration reads false while hydrating",
    moduleLevel(
      `const [el, setEl] = createSignal<HTMLDivElement>();
const visible = createRoot(() => createVisibilityObserver(el));`,
      `<div ref={setEl}>target</div>
      <Loading fallback={<i id="fallback">loading</i>}>
        <Show when={visible()} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>
      </Loading>`,
    ),
  );

  // Such an observer may already have reported before hydrate() (it watches an element that existed
  // first), with no later report. Its readers must still switch to the live value once hydration
  // ends. A detached element stands in for the server-rendered one the module observes.
  const reportedBeforeHydration = (moduleCode: string, body: string) => async () => {
    (globalThis as any).__ioReport = (el: Element) => {
      observers.at(-1)!.callback([{ target: el, isIntersecting: true } as any], {} as any);
    };
    try {
      await expectPrimitiveHydrates(
        {
          imports: `import { Show, createRoot, flush } from "solid-js";
${imports}
const probe = typeof document === "undefined" ? undefined : document.createElement("div");
${moduleCode}
flush();
if (probe) (globalThis as any).__ioReport?.(probe);
flush();`,
          setup: ``,
          body,
          inspect: container => {
            // No further reports: hydration ending alone must update the reader.
            flush();
            expect(container.querySelector("#value")!.textContent).toBe("visible");
          },
        },
        import.meta.dirname,
      );
    } finally {
      delete (globalThis as any).__ioReport;
    }
  };

  it(
    "isVisible of an observer that reported before hydration updates when hydration ends",
    reportedBeforeHydration(
      `const [, isVisible] = createRoot(() => createIntersectionObserver(() => (probe ? [probe] : [])));`,
      `<Show when={!!probe && isVisible(probe)} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>`,
    ),
  );

  it(
    "createVisibilityObserver that reported before hydration updates when hydration ends",
    reportedBeforeHydration(
      `const visible = createRoot(() => createVisibilityObserver(() => probe));`,
      `<Show when={visible()} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>`,
    ),
  );
});
