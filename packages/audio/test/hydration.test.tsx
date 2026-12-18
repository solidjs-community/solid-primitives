import { describe, it } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// The server returns a stub and creates no reactive nodes; on the client the only reactive node
// (the effect that follows an accessor source) is transparent, so hydration ids line up (#1181).
// The values read while rendering (playing/volume/currentTime) match the server stub's.
const imports = `import { createAudio } from "@solid-primitives/audio";`;
const body = `<b id="v">{String(audio.playing())}|{audio.volume()}|{audio.currentTime()}</b>`;

const cases: [string, string][] = [
  ["createAudio with a plain source", `const audio = createAudio("a.mp3");`],
  ["createAudio with an accessor source", `const audio = createAudio(() => "a.mp3");`],
];

describe("audio hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup, body }, import.meta.dirname),
  );
});
