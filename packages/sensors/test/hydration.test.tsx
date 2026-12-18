import { describe, it, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import { untrack } from "solid-js";
import {
  createAccelerometer,
  createBattery,
  createCompass,
  createGyroscope,
  createSensor,
} from "@solid-primitives/sensors";`;

// Every creator returns a stub on the server and creates only plain signals (no hydration ids)
// on the client (#1181).
const cases: [string, string][] = [
  ["createAccelerometer()", `createAccelerometer();`],
  ["createAccelerometer(true, 50)", `createAccelerometer(true, 50);`],
  ["createGyroscope()", `createGyroscope();`],
  ["createCompass()", `createCompass();`],
  ["createBattery()", `createBattery();`],
  [
    "createSensor(SensorClass)",
    `createSensor(class extends EventTarget { activated = false; hasReading = false; timestamp = undefined; start() {} stop() {} });`,
  ],
];

describe("sensors hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});

// Values read during render: the hydrating client must read what the server rendered. jsdom
// fires no device events and has no Battery API, so the client value stays at its initial one,
// which must be the server's too (or the DOM keeps the server's text while the accessor reads
// something else).
const valueCases: [string, string][] = [
  ["createAccelerometer", `createAccelerometer()`],
  ["createBattery", `createBattery()`],
  ["createGyroscope", `(() => { const g = createGyroscope(); return () => ({ ...g }); })()`],
  ["createCompass", `(() => { const c = createCompass(); return () => ({ ...c }); })()`],
];

describe("sensors hydration: values read during render", () => {
  it.each(valueCases)("%s reads the server's value while hydrating", (_, create) => {
    const g = globalThis as any;
    return expectPrimitiveHydrates(
      {
        imports,
        setup: `const read = ${create};
  const text = () => String(JSON.stringify(read()));
  (globalThis as any).__sensorText = text;
  (globalThis as any).__sensorAtHydration = untrack(text);`,
        body: `<b id="value">{text()}</b>`,
        inspect: container => {
          const text = g.__sensorText as () => string;
          const atHydration = g.__sensorAtHydration as string;
          delete g.__sensorText;
          delete g.__sensorAtHydration;
          const rendered = container.querySelector("#value")!.textContent;
          expect(atHydration).toBe(rendered);
          expect(text()).toBe(rendered);
        },
      },
      import.meta.dirname,
    );
  });
});
