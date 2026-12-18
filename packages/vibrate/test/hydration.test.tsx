import { describe, it, beforeAll, afterAll } from "vitest";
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
