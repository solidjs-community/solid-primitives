import {
  makeGeolocation,
  makeGeolocationWatcher,
  createGeolocation,
  createGeolocationWatcher,
  createDistance,
  createWithinRadius,
} from "../src/index.js";
import { createComponent, createMemo, Loading } from "solid-js";
import { renderToStream, renderToString } from "@solidjs/web";
import { describe, expect, it } from "vitest";

const ipSeed = { latitude: 37.7749, longitude: -122.4194 };

describe("API doesn't break in SSR", () => {
  it("makeGeolocation() - SSR", async () => {
    const [query, cleanup] = makeGeolocation();
    expect(cleanup).toBeInstanceOf(Function);
    await expect(query()).rejects.toThrow();
  });

  it("makeGeolocationWatcher() - SSR", () => {
    const [store, cleanup] = makeGeolocationWatcher();
    expect(store.location).toBe(null);
    expect(store.error).toBe(null);
    expect(cleanup).toBeInstanceOf(Function);
  });

  it("createGeolocation() - SSR returns a refetch no-op", () => {
    const [, refetch] = createGeolocation();
    expect(refetch).toBeInstanceOf(Function);
  });

  it("createGeolocationWatcher() - SSR error() is null", () => {
    const { error } = createGeolocationWatcher(true);
    expect(error()).toBe(null);
  });
});

// The server has no position, so a read must stay pending: <Loading> renders its fallback and the
// client resolves the value after hydration. The stubs used to throw
// `new NotReadyError("<message>")`, which Solid treats as the pending *source* and calls `.then`
// on ("error.source?.then is not a function").
const renderModes = {
  renderToString: (app: () => unknown) => renderToString(app as any),
  renderToStream: (app: () => unknown) => renderToStream(app as any) as unknown as Promise<string>,
};

const inLoading = (read: () => unknown) =>
  createComponent(Loading, {
    fallback: "locating",
    get children() {
      return (() => String(read())) as any;
    },
  });

describe("SSR inside <Loading>", () => {
  for (const [mode, render] of Object.entries(renderModes)) {
    it(`createGeolocation() through a component-body memo renders the fallback (${mode})`, async () => {
      const html = await render(() => {
        const [location] = createGeolocation();
        const latitude = createMemo(() => location().then(c => c.latitude));
        return inLoading(latitude);
      });
      expect(html).toContain("locating");
    });

    it(`createGeolocationWatcher() renders the fallback (${mode})`, async () => {
      const html = await render(() => {
        const { location } = createGeolocationWatcher(true);
        return inLoading(() => location().latitude);
      });
      expect(html).toContain("locating");
    });

    it(`createGeolocationWatcher() through a component-body memo renders the fallback (${mode})`, async () => {
      const html = await render(() => {
        const { location } = createGeolocationWatcher(true);
        const latitude = createMemo(() => location().latitude);
        return inLoading(latitude);
      });
      expect(html).toContain("locating");
    });

    it(`createGeolocationWatcher() with initialLocation renders the seed (${mode})`, async () => {
      const html = await render(() => {
        const { location } = createGeolocationWatcher(true, undefined, ipSeed);
        const coords = createMemo(() => location());
        return inLoading(() => coords().latitude);
      });
      expect(html).toContain(String(ipSeed.latitude));
    });
  }

  it("createGeolocation() with initialLocation streams the seed", async () => {
    const html = await renderModes.renderToStream(() => {
      const [location] = createGeolocation(undefined, ipSeed);
      const coords = createMemo(() => location());
      return inLoading(() => coords().latitude);
    });
    expect(html).toContain(String(ipSeed.latitude));
    // Serialized into the stream payload as plain data, without the toJSON method.
    expect(html).not.toContain("toJSON");
  });

  it("reading outside <Loading> fails with Solid's boundary diagnostic", () => {
    expect(() =>
      renderToString(() => {
        const { location } = createGeolocationWatcher(true);
        const latitude = createMemo(() => location().latitude);
        return String(latitude());
      }),
    ).toThrow("ASYNC_OUTSIDE_LOADING_BOUNDARY");
  });
});

describe("SSR with initialLocation (IP-seeded coordinates)", () => {
  it("createGeolocation() - SSR resolves with seed instead of throwing", async () => {
    const [location, refetch] = createGeolocation(undefined, ipSeed);
    const coords = await location();
    expect(coords.latitude).toBe(ipSeed.latitude);
    expect(coords.longitude).toBe(ipSeed.longitude);
    expect(refetch).toBeInstanceOf(Function);
  });

  it("createGeolocationWatcher() - SSR returns seed instead of throwing", () => {
    const { location, error } = createGeolocationWatcher(true, undefined, ipSeed);
    const coords = location();
    expect(coords.latitude).toBe(ipSeed.latitude);
    expect(coords.longitude).toBe(ipSeed.longitude);
    expect(error()).toBe(null);
  });

  it("createDistance() - SSR returns distance from seed", () => {
    const target = { latitude: ipSeed.latitude + 1, longitude: ipSeed.longitude };
    const distance = createDistance(target, { initialLocation: ipSeed });
    const d = distance();
    expect(d).not.toBeNull();
    expect(d!).toBeGreaterThan(100);
    expect(d!).toBeLessThan(120);
  });

  it("createDistance() - SSR without seed still returns null", () => {
    const distance = createDistance(ipSeed);
    expect(distance()).toBeNull();
  });

  it("createWithinRadius() - SSR returns true when seed is inside radius", () => {
    const within = createWithinRadius(ipSeed, 1000, { initialLocation: ipSeed });
    expect(within()).toBe(true);
  });

  it("createWithinRadius() - SSR returns false when seed is outside radius", () => {
    const farCenter = { latitude: ipSeed.latitude + 1, longitude: ipSeed.longitude };
    const within = createWithinRadius(farCenter, 1000, { initialLocation: ipSeed });
    expect(within()).toBe(false);
  });

  it("createWithinRadius() - SSR without seed still returns false", () => {
    const within = createWithinRadius(ipSeed, 1000);
    expect(within()).toBe(false);
  });
});
