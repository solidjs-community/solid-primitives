import { afterAll, beforeAll, describe, it } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// jsdom has neither AudioContext nor navigator.mediaDevices. Install stubs whose requests never
// resolve (so the streams stay at their initial `undefined`), and restore whatever was there
// before: vitest runs files in one worker (isolate: false).
const originalAudioContext = (globalThis as any).AudioContext;
const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
beforeAll(() => {
  (globalThis as any).AudioContext = class {
    state = "running";
    resume = () => Promise.resolve();
    close = () => ((this.state = "closed"), Promise.resolve());
    createAnalyser = () => ({
      frequencyBinCount: 64,
      getByteFrequencyData: (array: Uint8Array) => array.fill(0),
      connect() {},
      disconnect() {},
    });
    createMediaStreamSource = () => ({ connect() {}, disconnect() {} });
  };
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: () => new Promise(() => {}),
      getDisplayMedia: () => new Promise(() => {}),
    },
  });
});
afterAll(() => {
  (globalThis as any).AudioContext = originalAudioContext;
  if (originalMediaDevices) Object.defineProperty(navigator, "mediaDevices", originalMediaDevices);
  else delete (navigator as any).mediaDevices;
});

// The server returns stubs and creates no reactive nodes; every node the client creates after the
// isServer guard is transparent, so hydration ids line up (#1181). The values read while
// rendering (no stream yet, amplitude 0) match the server's.
const imports = `import {
  createStream,
  createScreen,
  createAmplitudeFromStream,
  createAmplitudeStream,
} from "@solid-primitives/mediastream";`;

const cases: [string, string, string][] = [
  [
    "createStream with plain constraints",
    `const [stream] = createStream({ audio: true });`,
    `<b id="v">{String(stream())}</b>`,
  ],
  [
    "createStream with an accessor",
    `const [stream] = createStream(() => ({ video: true }));`,
    `<b id="v">{String(stream())}</b>`,
  ],
  [
    "createStream(undefined)",
    `const [stream] = createStream(undefined);`,
    `<b id="v">{String(stream())}</b>`,
  ],
  [
    "createScreen with plain constraints",
    `const [stream] = createScreen({ video: true });`,
    `<b id="v">{String(stream())}</b>`,
  ],
  [
    "createScreen with an accessor",
    `const [stream] = createScreen(() => undefined);`,
    `<b id="v">{String(stream())}</b>`,
  ],
  [
    "createAmplitudeFromStream with a plain stream",
    `const [amplitude] = createAmplitudeFromStream(undefined);`,
    `<b id="v">{amplitude()}</b>`,
  ],
  [
    "createAmplitudeFromStream with an accessor",
    `const [amplitude] = createAmplitudeFromStream(() => undefined);`,
    `<b id="v">{amplitude()}</b>`,
  ],
  [
    "createAmplitudeStream",
    `const [amplitude, { stream }] = createAmplitudeStream({ audio: true });`,
    `<b id="v">{amplitude()}|{String(stream())}</b>`,
  ],
];

describe("mediastream hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup, body) =>
    expectPrimitiveHydrates({ imports, setup, body }, import.meta.dirname),
  );
});
