import { describe, it, expect } from "vitest";
import { flush } from "solid-js";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
} from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import {
  createTimer,
  createTimeoutLoop,
  createPolled,
  createIntervalCounter,
  createPausableTimer,
} from "@solid-primitives/timer";`;

// The server creates no reactive nodes for these primitives; on the client every node they create
// is transparent, so hydration ids line up (#1181). Every timeout shape that changes the code path.
const cases: [string, string][] = [
  ["createTimer with a number delay", `createTimer(() => {}, 1000, setInterval);`],
  ["createTimer with an accessor delay", `createTimer(() => {}, () => 1000, setInterval);`],
  ["createTimer with an accessor timeout", `createTimer(() => {}, () => 1000, setTimeout);`],
  ["createTimeoutLoop with a number timeout", `createTimeoutLoop(() => {}, 1000);`],
  ["createTimeoutLoop with an accessor timeout", `createTimeoutLoop(() => {}, () => 1000);`],
  ["createPolled with a number timeout", `createPolled(() => 1, 1000);`],
  ["createPolled with an accessor timeout", `createPolled(() => 1, () => 1000);`],
  ["createIntervalCounter with a number timeout", `createIntervalCounter(1000);`],
  ["createIntervalCounter with an accessor timeout", `createIntervalCounter(() => 1000);`],
  ["createPausableTimer with a number delay", `createPausableTimer(() => {}, 5000);`],
  ["createPausableTimer with an accessor delay", `createPausableTimer(() => {}, () => 5000);`],
  [
    "createPausableTimer with autoStart: false and pauseWhenHidden",
    `createPausableTimer(() => {}, () => 5000, { autoStart: false, pauseWhenHidden: true });`,
  ],
];

describe("timer hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe("timer hydration: values read during render", () => {
  // The server rendered fn(undefined) = 1. The hydrating client must read the same, and the
  // rendered text must keep updating afterwards (it is part of the hydrated tree, not detached).
  it("createPolled renders the server's first value, then updates on each tick", async () => {
    const result = await renderHydrationRoundTrip(
      `import { untrack } from "solid-js";
${imports}
export default function App() {
  const polled = createPolled((prev?: number) => (prev ?? 0) + 1, 10);
  (globalThis as any).__timerPolled = untrack(polled);
  return <div><b id="value">{polled()}</b><p id="sib">after</p></div>;
}`,
      import.meta.dirname,
    );
    try {
      const hydrating = (globalThis as any).__timerPolled;
      delete (globalThis as any).__timerPolled;
      expect(result.consoleMessages).toEqual([]);
      expect(result.html).toContain(">1<");
      expect(hydrating).toBe(1);
      await wait(50);
      flush();
      expect(Number(result.container.querySelector("#value")!.textContent)).toBeGreaterThan(1);
    } finally {
      result.cleanup();
    }
  });

  // The server's timer is inert: it rendered "inactive" with the full delay remaining. The client
  // timer has already started, so while hydrating it must read the same, then switch.
  it("createPausableTimer reads the server's state while hydrating, then its own", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { untrack } from "solid-js";\n${imports}`,
        setup: `const timer = createPausableTimer(() => {}, 5000);
  (globalThis as any).__timerPausable = {
    timer,
    hydrating: [untrack(timer.isActive), untrack(timer.isPaused), untrack(timer.remaining)],
  };`,
        body: `<b id="active">{String(timer.isActive())}</b><b id="paused">{String(timer.isPaused())}</b><b id="remaining">{timer.remaining()}</b>`,
        inspect: container => {
          const { timer, hydrating } = (globalThis as any).__timerPausable;
          delete (globalThis as any).__timerPausable;
          expect(hydrating).toEqual([false, false, 5000]);
          // Hydration has ended: the DOM shows the client's running timer.
          expect(container.querySelector("#active")!.textContent).toBe("true");
          expect(container.querySelector("#paused")!.textContent).toBe("false");
          expect(Number(container.querySelector("#remaining")!.textContent)).toBeLessThan(5000);
          expect(timer.isActive()).toBe(true);
          timer.pause();
          flush();
          expect(container.querySelector("#active")!.textContent).toBe("false");
          expect(container.querySelector("#paused")!.textContent).toBe("true");
        },
      },
      import.meta.dirname,
    ));

  it("createPausableTimer with autoStart: false matches the server and starts on demand", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { untrack } from "solid-js";\n${imports}`,
        setup: `const timer = createPausableTimer(() => {}, () => 5000, { autoStart: false });
  (globalThis as any).__timerPausable = {
    timer,
    hydrating: [untrack(timer.isActive), untrack(timer.remaining)],
  };`,
        body: `<b id="active">{String(timer.isActive())}</b><b id="remaining">{timer.remaining()}</b>`,
        inspect: container => {
          const { timer, hydrating } = (globalThis as any).__timerPausable;
          delete (globalThis as any).__timerPausable;
          expect(hydrating).toEqual([false, 5000]);
          expect(container.querySelector("#active")!.textContent).toBe("false");
          expect(container.querySelector("#remaining")!.textContent).toBe("5000");
          timer.start();
          flush();
          expect(container.querySelector("#active")!.textContent).toBe("true");
        },
      },
      import.meta.dirname,
    ));

  // If the tab is hidden during hydration, the timer claims the server's idle state (`false`,
  // `false`), starts and immediately pauses on settle (`false`, `true`), and resumes once the
  // document becomes visible again.
  it("createPausableTimer with pauseWhenHidden pauses on settle when hidden and resumes on visible", async () => {
    const originalVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
    let state: DocumentVisibilityState = "hidden";
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => state,
    });
    try {
      await expectPrimitiveHydrates(
        {
          imports: `import { untrack } from "solid-js";\n${imports}`,
          setup: `const timer = createPausableTimer(() => {}, 5000, { pauseWhenHidden: true });
  (globalThis as any).__hiddenTimer = {
    timer,
    hydrating: [untrack(timer.isActive), untrack(timer.isPaused)],
  };`,
          body: `<b id="active">{String(timer.isActive())}</b><b id="paused">{String(timer.isPaused())}</b>`,
          inspect: container => {
            const { timer, hydrating } = (globalThis as any).__hiddenTimer;
            delete (globalThis as any).__hiddenTimer;
            expect(hydrating).toEqual([false, false]);
            expect(container.querySelector("#active")!.textContent).toBe("false");
            expect(container.querySelector("#paused")!.textContent).toBe("true");
            state = "visible";
            document.dispatchEvent(new Event("visibilitychange"));
            flush();
            expect(container.querySelector("#active")!.textContent).toBe("true");
            expect(container.querySelector("#paused")!.textContent).toBe("false");
            timer.stop();
          },
        },
        import.meta.dirname,
      );
    } finally {
      if (originalVisibility)
        Object.defineProperty(document, "visibilityState", originalVisibility);
      else delete (document as any).visibilityState;
    }
  });
});
