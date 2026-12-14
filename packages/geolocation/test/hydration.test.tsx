import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// jsdom has no navigator.geolocation. Install a recording watchPosition so tests can deliver a fix
// after hydration. Another test file in this worker (isolate: false) may already have defined a
// non-configurable stub, so patch its methods in that case, and restore everything afterwards.
const watchers: PositionCallback[] = [];
const errorWatchers: PositionErrorCallback[] = [];
const fake = {
  watchPosition: (success: PositionCallback, error?: PositionErrorCallback | null) => {
    if (error) errorWatchers.push(error);
    return watchers.push(success);
  },
  clearWatch: () => {},
  getCurrentPosition: () => {},
};
const existing = (navigator as any).geolocation as Record<string, unknown> | undefined;
const saved = existing && { ...existing };
beforeAll(() => {
  if (existing) Object.assign(existing, fake);
  else Object.defineProperty(navigator, "geolocation", { configurable: true, value: fake });
});
afterAll(() => {
  if (existing) Object.assign(existing, saved);
  else delete (navigator as any).geolocation;
});

const deliverFix = (latitude: number, longitude: number) => {
  errorWatchers.length = 0;
  for (const cb of watchers.splice(0)) cb({ coords: { latitude, longitude } } as any);
  flush();
};

const imports = `import { createSignal } from "solid-js";
import {
  createGeolocationWatcher,
  createDistance,
  createWithinRadius,
} from "@solid-primitives/geolocation";`;

const seed = `{ latitude: 10, longitude: 10 }`;
const target = `{ latitude: 10, longitude: 10 }`;

// The server returns stubs and creates no reactive nodes; the client's watcher effect is
// transparent, so later siblings keep hydrating in every shape (#1181).
const cases: [string, string][] = [
  ["createGeolocationWatcher(true)", `createGeolocationWatcher(true);`],
  ["createGeolocationWatcher(false)", `createGeolocationWatcher(false);`],
  [
    "createGeolocationWatcher(accessor, accessor options)",
    `const [on] = createSignal(true);
  createGeolocationWatcher(on, () => ({ enableHighAccuracy: true }));`,
  ],
  ["createGeolocationWatcher with a seed", `createGeolocationWatcher(true, {}, ${seed});`],
  ["createDistance", `createDistance(${target});`],
  ["createDistance with a seed", `createDistance(${target}, { initialLocation: ${seed} });`],
  ["createWithinRadius", `createWithinRadius(${target}, 500);`],
  [
    "createWithinRadius with a seed",
    `createWithinRadius(${target}, 500, { initialLocation: ${seed} });`,
  ],
];

describe("geolocation hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});

describe("geolocation hydration: values read during render", () => {
  it("a seeded watcher reads the seed, as on the server, then the first fix", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const { location } = createGeolocationWatcher(true, {}, ${seed});`,
        body: `<b id="value">{location().latitude}</b>`,
        inspect: container => {
          expect(container.querySelector("#value")!.textContent).toBe("10");
          deliverFix(20, 10);
          expect(container.querySelector("#value")!.textContent).toBe("20");
        },
      },
      import.meta.dirname,
    ));

  it("createDistance reads null, as on the server, then the distance", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const distance = createDistance(${target});`,
        body: `<b id="value">{String(distance())}</b>`,
        inspect: container => {
          expect(container.querySelector("#value")!.textContent).toBe("null");
          deliverFix(10, 10);
          expect(container.querySelector("#value")!.textContent).toBe("0");
        },
      },
      import.meta.dirname,
    ));

  it("createWithinRadius reads false, as on the server, then true", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const nearby = createWithinRadius(${target}, 500);`,
        body: `<b id="value">{String(nearby())}</b>`,
        inspect: container => {
          expect(container.querySelector("#value")!.textContent).toBe("false");
          deliverFix(10, 10);
          expect(container.querySelector("#value")!.textContent).toBe("true");
        },
      },
      import.meta.dirname,
    ));

  // A streamed <Loading> boundary can still be hydrating after the first fix arrives. Until
  // hydration settles every read must return what the server rendered: the seed, `null`/`false`
  // without one, and no error. `holdHydration` keeps hydration in progress, as a pending boundary
  // does. Never leave hydration held for the rest of the worker (isolate: false).
  const held =
    (setup: string, body: string, during: string, after: string, fix = () => deliverFix(20, 10)) =>
    async () => {
      try {
        await expectPrimitiveHydrates(
          {
            imports: `import { sharedConfig } from "solid-js";\n${imports}`,
            setup: `(globalThis as any).__releaseHydration = (sharedConfig as any).holdHydration?.();
  ${setup}`,
            body,
            inspect: container => {
              fix();
              expect(container.querySelector("#value")!.textContent).toBe(during);
              (globalThis as any).__releaseHydration();
              delete (globalThis as any).__releaseHydration;
              flush();
              expect(container.querySelector("#value")!.textContent).toBe(after);
            },
          },
          import.meta.dirname,
        );
      } finally {
        (globalThis as any).__releaseHydration?.();
        delete (globalThis as any).__releaseHydration;
      }
    };

  it(
    "a seeded watcher keeps the seed while hydration is held, even after a fix",
    held(
      `const { location } = createGeolocationWatcher(true, {}, ${seed});`,
      `<b id="value">{location().latitude}</b>`,
      "10",
      "20",
    ),
  );

  it(
    "a watcher's error stays null while hydration is held",
    held(
      `const { error } = createGeolocationWatcher(true, {}, ${seed});`,
      `<b id="value">{String(error()?.code ?? null)}</b>`,
      "null",
      "1",
      () => {
        for (const cb of errorWatchers.splice(0)) cb({ code: 1, message: "denied" } as any);
        flush();
      },
    ),
  );

  it(
    "createDistance keeps null while hydration is held, even after a fix",
    held(
      `const distance = createDistance(${target});`,
      `<b id="value">{String(distance())}</b>`,
      "null",
      "0",
      () => deliverFix(10, 10),
    ),
  );

  it(
    "a seeded createWithinRadius keeps the seed's answer while hydration is held",
    held(
      `const nearby = createWithinRadius(${target}, 500, { initialLocation: ${seed} });`,
      `<b id="value">{String(nearby())}</b>`,
      "true",
      "false",
    ),
  );
});
