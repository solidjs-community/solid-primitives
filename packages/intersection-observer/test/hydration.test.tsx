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
  const visible = createVisibilityObserver(el);`,
        body: `<div ref={setEl}>target</div>
      <Loading fallback={<i id="fallback">loading</i>}>
        <Show when={visible()} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>
      </Loading>`,
        inspect: container => {
          expect(container.querySelector("#fallback")).toBeNull();
          expect(container.querySelector("#value")!.textContent).toBe("hidden");
          reportAllVisible();
          expect(container.querySelector("#value")!.textContent).toBe("visible");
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
  const [, isVisible] = createIntersectionObserver(els);`,
        body: `<div ref={e => { el = e; setEls([e]); }}>target</div>
      <Loading fallback={<i id="fallback">loading</i>}>
        <Show when={!!el && isVisible(el)} fallback={<b id="value">hidden</b>}><b id="value">visible</b></Show>
      </Loading>`,
        inspect: container => {
          expect(container.querySelector("#fallback")).toBeNull();
          expect(container.querySelector("#value")!.textContent).toBe("hidden");
          // Read before the element was first reported, the value must still update after.
          reportAllVisible();
          expect(container.querySelector("#value")!.textContent).toBe("visible");
        },
      },
      import.meta.dirname,
    ));
});
