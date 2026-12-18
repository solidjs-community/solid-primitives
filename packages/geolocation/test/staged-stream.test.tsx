import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";

let watchers: PositionCallback[] = [];
const fake = {
  watchPosition: (success: PositionCallback) => watchers.push(success),
  clearWatch: () => {},
  getCurrentPosition: () => {},
};
const existing = (navigator as any).geolocation as Record<string, unknown> | undefined;
const saved = existing && { ...existing };

beforeAll(() => {
  if (existing) Object.assign(existing, fake);
  else Object.defineProperty(navigator, "geolocation", { configurable: true, value: fake });
});
beforeEach(() => {
  watchers = [];
});
afterAll(() => {
  if (existing) Object.assign(existing, saved);
  else delete (navigator as any).geolocation;
});

const deliverFix = (latitude: number, longitude: number) => {
  for (const cb of watchers.splice(0)) cb({ coords: { latitude, longitude } } as any);
  flush();
};

const check = async (
  report: ReaderReport,
  setupRead: boolean,
  values: { server: string; live: string },
) => {
  if (!setupRead) return expectInvariant(report, values);
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe(values.live);
  expect(report.shell.clickWhilePending).toBe(values.live);
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, values.server]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe(values.live);
  }
  expect(report.final).toEqual({
    shell: values.live,
    a: values.live,
    b: values.live,
    click: values.live,
  });
};

describe("geolocation hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false]) {
    it(`seeded createGeolocationWatcher (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createGeolocationWatcher } from "@solid-primitives/geolocation";`,
          setup: `const { location } = createGeolocationWatcher(true, {}, { latitude: 10, longitude: 10 });
  const read = () => location().latitude;
  const makeLateRead = () => read;`,
          setupRead,
          makeLive: () => deliverFix(20, 10),
        },
        import.meta.dirname,
      );
      await check(report, setupRead, { server: "10", live: "20" });
    });

    it(`createDistance (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createDistance } from "@solid-primitives/geolocation";`,
          setup: `const distance = createDistance({ latitude: 10, longitude: 10 });
  const read = distance;
  const makeLateRead = () => read;`,
          setupRead,
          makeLive: () => deliverFix(10, 10),
        },
        import.meta.dirname,
      );
      await check(report, setupRead, { server: "null", live: "0" });
    });

    it(`createWithinRadius (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createWithinRadius } from "@solid-primitives/geolocation";`,
          setup: `const nearby = createWithinRadius({ latitude: 10, longitude: 10 }, 500);
  const read = nearby;
  const makeLateRead = () => read;`,
          setupRead,
          makeLive: () => deliverFix(10, 10),
        },
        import.meta.dirname,
      );
      await check(report, setupRead, { server: "false", live: "true" });
    });
  }
});
