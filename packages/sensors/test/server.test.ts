import { describe, test, expect } from "vitest";
import { existsSync } from "node:fs";
import * as source from "../src/index.js";

// The built output must keep `@solidjs/web` external so `isServer` resolves through the server
// export condition. When it was bundled, the browser build's `isServer = false` was inlined and
// the primitives ran client code (window.addEventListener) on the server. `dist` only exists after
// `pnpm build` (CI builds before testing), so it is checked when present.
const distEntry = new URL("../dist/index.js", import.meta.url);
const builds: [string, () => Promise<typeof source>][] = [["src", async () => source]];
if (existsSync(distEntry)) builds.push(["dist", () => import(/* @vite-ignore */ distEntry.href)]);

describe.each(builds)("API doesn't break in SSR (%s)", (_, load) => {
  test("createAccelerometer() - SSR", async () => {
    const { createAccelerometer } = await load();
    expect(createAccelerometer()()).toBeUndefined();
  });

  test("createGyroscope() - SSR", async () => {
    const { createGyroscope } = await load();
    expect(createGyroscope()).toEqual({ alpha: 0, beta: 0, gamma: 0 });
  });

  test("createSensor() - SSR returns undefined accessor", async () => {
    const { createSensor } = await load();
    class FakeSensor extends EventTarget {
      activated = false;
      hasReading = false;
      timestamp = undefined;
      start() {}
      stop() {}
    }
    expect(createSensor(FakeSensor)()).toBeUndefined();
  });

  test("createCompass() - SSR", async () => {
    const { createCompass } = await load();
    expect(createCompass()).toEqual({ x: 0, y: 0, z: 0 });
  });

  test("createBattery() - SSR returns undefined accessor", async () => {
    const { createBattery } = await load();
    expect(createBattery()()).toBeUndefined();
  });
});
