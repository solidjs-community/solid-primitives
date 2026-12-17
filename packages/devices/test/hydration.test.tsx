import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
} from "../../../scripts/test-utils/hydration-harness.ts";

// jsdom has no navigator.mediaDevices. Install a stub that reports one device of each kind;
// vitest runs files in one worker (isolate: false), so restore the previous value after.
const device = (kind: MediaDeviceKind) =>
  ({ deviceId: kind, groupId: "g", kind, label: kind, toJSON: () => ({}) }) as MediaDeviceInfo;
const devices = [device("audioinput"), device("audiooutput"), device("videoinput")];
const original = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
beforeAll(() => {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      enumerateDevices: () => Promise.resolve(devices),
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });
});
afterAll(() => {
  if (original) Object.defineProperty(navigator, "mediaDevices", original);
  else delete (navigator as any).mediaDevices;
});

const imports = `import { createDevices, createMicrophones, createSpeakers, createCameras } from "@solid-primitives/devices";`;

// The server returns an empty list and creates no reactive nodes; the client's filtering memos
// must be transparent, or every later sibling misses its hydration id (#1181). Every list reads
// empty while hydrating, as on the server, and fills in once the devices are enumerated.
describe("devices hydration", () => {
  it.each([
    ["createDevices", 3],
    ["createMicrophones", 1],
    ["createSpeakers", 1],
    ["createCameras", 1],
  ] as const)("%s keeps later siblings hydrating", (name, count) =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const list = ${name}();`,
        body: `<b id="count">{list().length}</b>`,
        inspect: container => {
          flush();
          expect(container.querySelector("#count")!.textContent).toBe(String(count));
        },
      },
      import.meta.dirname,
    ),
  );
});

const counts = [
  ["createDevices", 3],
  ["createMicrophones", 1],
  ["createSpeakers", 1],
  ["createCameras", 1],
] as const;

// `holdHydration` keeps the page's hydration in progress, as a pending streamed boundary does.
// The reader claims the server DOM with the server's empty list, but once its own claim is over
// it is interactive: it must pick up the enumerated devices without waiting for the rest of the
// page (an earlier version held every read until the whole page settled, so an interactive
// reader stayed stale while any boundary streamed). Readers still claiming are covered by
// staged-stream.test.tsx.
describe("devices hydration: held hydration", () => {
  it.each(counts)("%s goes live once its own claim is over", async (name, count) => {
    const result = await renderHydrationRoundTrip(
      `import { sharedConfig } from "solid-js";
${imports}
export default function App() {
  (globalThis as any).__releaseHydration = (sharedConfig as any).holdHydration?.();
  const list = ${name}();
  return <b id="count">{list().length}</b>;
}`,
      import.meta.dirname,
    );
    try {
      const text = () => result.container.querySelector("#count")!.textContent;
      expect(result.consoleMessages).toEqual([]);
      // Let enumerateDevices() resolve while hydration is still held.
      await new Promise(resolve => setTimeout(resolve, 0));
      flush();
      expect(text()).toBe(String(count));
      (globalThis as any).__releaseHydration();
      delete (globalThis as any).__releaseHydration;
      flush();
      expect(text()).toBe(String(count));
    } finally {
      // Never leave hydration held for the rest of the worker (isolate: false).
      (globalThis as any).__releaseHydration?.();
      delete (globalThis as any).__releaseHydration;
      result.cleanup();
    }
  });
});

// A list created outside hydration (a module-level root runs before hydrate()) may be enumerated
// before hydrate(), with no later change. Reads while hydrating return the server's empty list,
// and readers must still switch to the live list once hydration ends.
describe("devices hydration: created outside hydration", () => {
  it.each(counts)("%s in a module-level root switches to the live list", (name, count) =>
    expectPrimitiveHydrates(
      {
        imports: `import { createRoot } from "solid-js";
${imports}
const list = createRoot(() => ${name}());`,
        setup: ``,
        body: `<b id="count">{list().length}</b>`,
        inspect: container => {
          flush();
          expect(container.querySelector("#count")!.textContent).toBe(String(count));
        },
      },
      import.meta.dirname,
    ),
  );
});
