import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// A manual requestAnimationFrame, so inspect (which is synchronous) can run frames. vitest runs
// files in one worker (isolate: false), so restore the originals after.
let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
const runFrame = (ts: number) => {
  const queued = frames;
  frames = new Map();
  queued.forEach(cb => cb(ts));
};
let originalRAF: typeof globalThis.requestAnimationFrame;
let originalCAF: typeof globalThis.cancelAnimationFrame;
beforeAll(() => {
  originalRAF = globalThis.requestAnimationFrame;
  originalCAF = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = cb => {
    frames.set(nextFrame, cb);
    return nextFrame++;
  };
  globalThis.cancelAnimationFrame = id => void frames.delete(id);
});
afterAll(() => {
  globalThis.requestAnimationFrame = originalRAF;
  globalThis.cancelAnimationFrame = originalCAF;
  frames.clear();
});

const imports = `import { createSignal, untrack } from "solid-js";
import { createRAF, createMs, targetFPS, useGlobalRAF, createScheduledLoop } from "@solid-primitives/raf";`;

// The server stubs create no reactive nodes; neither may the client, so later siblings keep
// their hydration ids (#1181). An accessor fps used to create a client-only memo in targetFPS.
const cases: [string, string][] = [
  ["createRAF started during render", `const [, start] = createRAF(() => {}); start();`],
  ["targetFPS with a number fps", `targetFPS(() => {}, 30);`],
  ["targetFPS with an accessor fps", `const [fps] = createSignal(30); targetFPS(() => {}, fps);`],
  ["createMs with a number fps", `createMs(60);`],
  ["createMs with an accessor fps", `const [fps] = createSignal(60); createMs(fps);`],
  [
    "useGlobalRAF with add() during render",
    `const [, add] = useGlobalRAF()(() => {}, true); add();`,
  ],
  [
    "createScheduledLoop started during render",
    `const [, start] = createScheduledLoop(cb => setTimeout(cb, 1000), clearTimeout)(() => {}); start();`,
  ],
];

describe("raf hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});

describe("raf hydration: values read during render", () => {
  it("createMs with an accessor fps reads 0 while hydrating, then counts", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [fps] = createSignal(60);
  const ms = createMs(fps);
  (globalThis as any).__rafMsAtHydration = untrack(ms);`,
        body: `<b id="value">{ms()}</b>`,
        inspect: container => {
          const atHydration = (globalThis as any).__rafMsAtHydration;
          delete (globalThis as any).__rafMsAtHydration;
          expect(container.querySelector("#value")!.textContent).toBe("0");
          expect(String(atHydration)).toBe("0");
          // The counter must still drive the server-rendered DOM after hydration.
          runFrame(1000);
          runFrame(1500);
          flush();
          expect(Number(container.querySelector("#value")!.textContent)).toBeGreaterThan(0);
        },
      },
      import.meta.dirname,
    ));

  // `add()` during render is synchronous on the client, so the server must render the same
  // `added()` value rather than a constant `false`.
  it("useGlobalRAF's added() reads the same on the server and the hydrating client", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [added, add, remove] = useGlobalRAF()(() => {});
  add();
  (globalThis as any).__rafAdded = { atHydration: untrack(added), added, remove };`,
        body: `<b id="value">{String(added())}</b>`,
        inspect: container => {
          const { atHydration, added, remove } = (globalThis as any).__rafAdded;
          delete (globalThis as any).__rafAdded;
          expect(container.querySelector("#value")!.textContent).toBe("true");
          expect(String(atHydration)).toBe("true");
          expect(added()).toBe(true);
          remove();
          flush();
          expect(container.querySelector("#value")!.textContent).toBe("false");
        },
      },
      import.meta.dirname,
    ));
});
