import { describe, expect, it } from "vitest";
import { untrack } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// The server returns stubs and creates no reactive nodes; on the client the effects that follow
// an accessor source or element are transparent, so hydration ids line up (#1181).
const imports = `import { createVideo, createVideoPlayer, createVideoFrameCallback } from "@solid-primitives/video";`;

const cases: [string, string, string?][] = [
  [
    "createVideo with a plain source",
    `const video = createVideo("a.mp4");`,
    `<b id="v">{String(video.playing())}|{video.currentTime()}</b>`,
  ],
  [
    "createVideo with an accessor source",
    `const video = createVideo(() => "a.mp4");`,
    `<b id="v">{String(video.playing())}|{video.currentTime()}</b>`,
  ],
  [
    "createVideoPlayer with an accessor source",
    `const video = createVideoPlayer(() => "a.mp4");`,
    `<b id="v">{video.volume()}|{String(video.muted())}</b>`,
  ],
  [
    "createVideoFrameCallback",
    `let el: HTMLVideoElement | undefined;
  const [running] = createVideoFrameCallback(() => el, () => {});`,
    `<b id="v">{String(running())}</b>`,
  ],
];

describe("video hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup, body) =>
    expectPrimitiveHydrates({ imports, setup, body }, import.meta.dirname),
  );
});

// The initial volume/muted/playbackRate/loop come from the options on both sides, so the server
// renders what the client reads while hydrating (Solid doesn't patch differing text then).
describe("video hydration: values read during render", () => {
  it("createVideoPlayer reflects its options on the server", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const video = createVideoPlayer("a.mp4", { volume: 0.5, muted: true, playbackRate: 2, loop: true });
  const read = () => \`\${video.volume()}|\${video.muted()}|\${video.playbackRate()}|\${video.loop()}\`;
  (globalThis as any).__videoRead = read;`,
        body: `<b id="v">{read()}</b>`,
        inspect: container => {
          const read = (globalThis as any).__videoRead as () => string;
          delete (globalThis as any).__videoRead;
          expect(untrack(read)).toBe("0.5|true|2|true");
          expect(container.querySelector("#v")!.textContent).toBe("0.5|true|2|true");
        },
      },
      import.meta.dirname,
    ));
});
