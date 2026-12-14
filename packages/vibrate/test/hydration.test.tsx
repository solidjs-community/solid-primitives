import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// jsdom has no navigator.vibrate, which would keep the client on the same unsupported path as the
// server. Stub it to cover supporting devices (Android). Vitest runs files in one worker
// (isolate: false), so remove it again afterwards.
const hadVibrate = "vibrate" in navigator;
const originalVibrate = (navigator as any).vibrate;
beforeAll(() => {
  Object.defineProperty(navigator, "vibrate", { configurable: true, value: () => true });
});
afterAll(() => {
  if (hadVibrate)
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: originalVibrate });
  else delete (navigator as any).vibrate;
});

const imports = `import { createVibrate, createPulse } from "@solid-primitives/vibrate";`;

// The server returns stubs and creates no reactive nodes; the client's effects that follow an
// accessor pattern / frequency are transparent (#1181).
const cases: [string, string][] = [
  ["createVibrate(pattern)", `createVibrate([200, 100]);`],
  ["createVibrate(accessor)", `createVibrate(() => 200, { interval: 500 });`],
  ["createPulse(hz)", `createPulse(2);`],
  ["createPulse(accessor)", `createPulse(() => 2, { dutyCycle: 0.25 });`],
];

describe("vibrate hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});

// The server can't know whether the device vibrates, so `supported` reads the server's `false`
// while hydrating and switches to the client's value once hydration settles.
describe("vibrate hydration: supported read during render", () => {
  it.each([
    ["createVibrate", `createVibrate(200)`],
    ["createPulse", `createPulse(2)`],
  ])("%s's supported reads false while hydrating, then true", (_, call) =>
    expectPrimitiveHydrates(
      {
        imports: `import { Show, untrack } from "solid-js";\n${imports}`,
        setup: `const v = ${call};
  (globalThis as any).__vibrateSupported = untrack(() => v.supported);
  (globalThis as any).__vibrate = v;`,
        body: `<b id="text">{String(v.supported)}</b>
      <Show when={v.supported} fallback={<i id="unsupported">no</i>}><button id="start">start</button></Show>`,
        inspect: container => {
          const g = globalThis as any;
          const hydrating = g.__vibrateSupported;
          const v = g.__vibrate as { supported: boolean };
          delete g.__vibrateSupported;
          delete g.__vibrate;
          expect(hydrating).toBe(false);
          expect(container.querySelector("#text")!.textContent).toBe("true");
          expect(container.querySelector("#unsupported")).toBeNull();
          expect(container.querySelector("#start")).not.toBeNull();
          expect(v.supported).toBe(true);
        },
      },
      import.meta.dirname,
    ),
  );
});

// Created outside hydration (a module-level root runs before hydrate()), `supported` must still
// read the server's `false` while hydrating, then switch once hydration ends.
describe("vibrate hydration: created before hydration", () => {
  it.each([
    ["createVibrate", `createVibrate(200)`],
    ["createPulse", `createPulse(2)`],
  ])("%s's supported reads false while hydrating, then true", (_, call) =>
    expectPrimitiveHydrates(
      {
        imports: `import { Show, createRoot } from "solid-js";\n${imports}\nconst v = createRoot(() => ${call});`,
        setup: ``,
        body: `<b id="text">{String(v.supported)}</b>
      <Show when={v.supported} fallback={<i id="unsupported">no</i>}><button id="start">start</button></Show>`,
        inspect: container => {
          expect(container.querySelector("#text")!.textContent).toBe("true");
          expect(container.querySelector("#unsupported")).toBeNull();
          expect(container.querySelector("#start")).not.toBeNull();
        },
      },
      import.meta.dirname,
    ),
  );
});
