import { describe, it, beforeAll, afterAll, afterEach, expect } from "vitest";
import { flush } from "solid-js";
import { mockCoordinates } from "./setup.js";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";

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
  getCurrentPosition: (success: PositionCallback) => {
    success({ coords: mockCoordinates } as GeolocationPosition);
  },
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

  // An interactive reader stays live when a GPS fix arrives even while another boundary keeps
  // hydration in progress (`holdHydration` stands in for a pending streamed boundary).
  const held =
    (setup: string, body: string, after: string, fix = () => deliverFix(20, 10)) =>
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
              expect(container.querySelector("#value")!.textContent).toBe(after);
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
    "a seeded watcher updates an interactive reader while another boundary is pending",
    held(
      `const { location } = createGeolocationWatcher(true, {}, ${seed});`,
      `<b id="value">{location().latitude}</b>`,
      "20",
    ),
  );

  it(
    "a watcher's error updates an interactive reader while another boundary is pending",
    held(
      `const { error } = createGeolocationWatcher(true, {}, ${seed});`,
      `<b id="value">{String(error()?.code ?? null)}</b>`,
      "1",
      () => {
        for (const cb of errorWatchers.splice(0)) cb({ code: 1, message: "denied" } as any);
        flush();
      },
    ),
  );

  it(
    "createDistance updates an interactive reader while another boundary is pending",
    held(
      `const distance = createDistance(${target});`,
      `<b id="value">{String(distance())}</b>`,
      "0",
      () => deliverFix(10, 10),
    ),
  );

  it(
    "a seeded createWithinRadius updates an interactive reader while another boundary is pending",
    held(
      `const nearby = createWithinRadius(${target}, 500, { initialLocation: ${seed} });`,
      `<b id="value">{String(nearby())}</b>`,
      "false",
    ),
  );
});

// Server stubs used to throw `new NotReadyError("<message>")`. Solid treats that argument as the
// async *source* and calls `.then` on it, so reading the value through a memo or a streamed
// <Loading> crashed SSR ("error.source?.then is not a function"). Seeded coordinates also
// carried a `toJSON` function, which seroval can't serialize in stream mode.

const QUERY_APP = `
import { createGeolocation } from "@solid-primitives/geolocation";
import { createMemo, Loading } from "solid-js";

export default function App() {
  const [location] = createGeolocation();
  const latitude = createMemo(() => location().then(c => c.latitude));
  return (
    <main>
      <Loading fallback={<i id="fallback">locating</i>}>
        <b id="value">{latitude()}</b>
      </Loading>
    </main>
  );
}
`;

const WATCHER_APP = `
import { createGeolocationWatcher } from "@solid-primitives/geolocation";
import { Loading } from "solid-js";

export default function App() {
  const { location } = createGeolocationWatcher(true);
  return (
    <main>
      <Loading fallback={<i id="fallback">locating</i>}>
        <b id="value">{location().latitude}</b>
      </Loading>
    </main>
  );
}
`;

const SEEDED_QUERY_APP = `
import { createGeolocation } from "@solid-primitives/geolocation";
import { createMemo, Loading } from "solid-js";

export default function App() {
  const [location] = createGeolocation(undefined, { latitude: 10, longitude: 20 });
  const coords = createMemo(() => location());
  return (
    <main>
      <Loading fallback={<i id="fallback">locating</i>}>
        <b id="value">{coords().latitude}</b>
      </Loading>
    </main>
  );
}
`;

const SEEDED_WATCHER_APP = `
import { createGeolocationWatcher } from "@solid-primitives/geolocation";
import { createMemo, Loading } from "solid-js";

export default function App() {
  const { location } = createGeolocationWatcher(true, undefined, { latitude: 10, longitude: 20 });
  const coords = createMemo(() => location());
  return (
    <main>
      <Loading fallback={<i id="fallback">locating</i>}>
        <b id="value">{coords().latitude}</b>
      </Loading>
    </main>
  );
}
`;

describe("geolocation SSR inside <Loading>", () => {
  let result: HydrationRoundTripResult | undefined;

  afterEach(() => {
    result?.cleanup();
    result = undefined;
  });

  it("createGeolocation() streams the <Loading> fallback and hydrates to the client fix", async () => {
    result = await renderHydrationRoundTrip(QUERY_APP, import.meta.dirname, { stream: true });
    expect(result.html).toContain("locating");
    expect(result.html).not.toContain('id="value"');
    expect(result.consoleMessages).toEqual([]);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(result.container.querySelector("#value")?.textContent).toBe(
      String(mockCoordinates.latitude),
    );
  });

  // renderToString hydration of any async memo inside <Loading> misses keys (a control app without
  // this package does too), so only stream mode asserts clean hydration logs here.
  for (const stream of [false, true]) {
    const mode = stream ? "renderToStream" : "renderToString";

    it(`createGeolocation() renders the <Loading> fallback (${mode})`, async () => {
      result = await renderHydrationRoundTrip(QUERY_APP, import.meta.dirname, { stream });
      expect(result.html).toContain("locating");
      expect(result.html).not.toContain('id="value"');
      if (stream) expect(result.consoleMessages).toEqual([]);
    });

    it(`createGeolocationWatcher() renders the <Loading> fallback (${mode})`, async () => {
      result = await renderHydrationRoundTrip(WATCHER_APP, import.meta.dirname, { stream });
      expect(result.html).toContain("locating");
      expect(result.html).not.toContain('id="value"');
      if (stream) expect(result.consoleMessages).toEqual([]);
    });

    it(`createGeolocationWatcher() with initialLocation renders the seed (${mode})`, async () => {
      result = await renderHydrationRoundTrip(SEEDED_WATCHER_APP, import.meta.dirname, { stream });
      expect(result.html).toMatch(/id="value">10<\/b>/);
      if (stream) expect(result.consoleMessages).toEqual([]);
    });
  }

  it("createGeolocation() with initialLocation streams the seed as plain data", async () => {
    result = await renderHydrationRoundTrip(SEEDED_QUERY_APP, import.meta.dirname, {
      stream: true,
    });
    expect(result.html).toMatch(/id="value">10<\/b>/);
    expect(result.html).not.toContain("toJSON");
    expect(result.consoleMessages).toEqual([]);
  });
});
