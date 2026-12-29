import { describe, test, expect } from "vitest";
import { existsSync } from "node:fs";
import * as source from "../src/index.js";

// The built output must keep `@solidjs/web` external so `isServer` resolves through the server
// export condition. When it was bundled, the browser build's `isServer = false` was inlined and
// the primitives ran client code (navigator.mediaDevices) on the server. `dist` only exists after
// `pnpm build` (CI builds before testing), so it is checked when present.
const distEntry = new URL("../dist/index.js", import.meta.url);
const builds: [string, () => Promise<typeof source>][] = [["src", async () => source]];
if (existsSync(distEntry)) builds.push(["dist", () => import(/* @vite-ignore */ distEntry.href)]);

describe.each(builds)("API doesn't break in SSR (%s)", (_, load) => {
  test("createDevices() - SSR", async () => {
    const { createDevices } = await load();
    expect(createDevices()()).toEqual([]);
  });

  test("createMicrophones() - SSR", async () => {
    const { createMicrophones } = await load();
    expect(createMicrophones()()).toEqual([]);
  });

  test("createSpeakers() - SSR", async () => {
    const { createSpeakers } = await load();
    expect(createSpeakers()()).toEqual([]);
  });

  test("createCameras() - SSR", async () => {
    const { createCameras } = await load();
    expect(createCameras()()).toEqual([]);
  });

  test("useDevices() - SSR", async () => {
    const { useDevices } = await load();
    expect(useDevices()()).toEqual([]);
  });

  test("useMicrophones() - SSR", async () => {
    const { useMicrophones } = await load();
    expect(useMicrophones()()).toEqual([]);
  });

  test("useSpeakers() - SSR", async () => {
    const { useSpeakers } = await load();
    expect(useSpeakers()()).toEqual([]);
  });

  test("useCameras() - SSR", async () => {
    const { useCameras } = await load();
    expect(useCameras()()).toEqual([]);
  });
});
