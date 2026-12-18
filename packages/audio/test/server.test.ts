import { makeAudio, makeAudioPlayer, createAudio } from "../src/index.js";
import { createComponent, createMemo, Loading } from "solid-js";
import { renderToStream, renderToString } from "@solidjs/web";
import { describe, expect, it } from "vitest";

// Server stubs used to throw `new NotReadyError("<message>")`. Solid treats that argument as the
// pending *source* and calls `.then` on it, so a read inside <Loading> crashed SSR. A value that
// only exists in the browser stays pending instead: <Loading> renders its fallback.
const renderModes = {
  renderToString: (app: () => unknown) => renderToString(app as any),
  renderToStream: (app: () => unknown) => renderToStream(app as any) as unknown as Promise<string>,
};

const inLoading = (read: () => unknown) =>
  createComponent(Loading, {
    fallback: "pending",
    get children() {
      return (() => String(read())) as any;
    },
  });

describe("API works in SSR", () => {
  it("makeAudio() - SSR returns stub player and noop cleanup", () => {
    const [player, cleanup] = makeAudio("https://example.com/audio.mp3");
    expect(player).toBeDefined();
    expect(cleanup).toBeInstanceOf(Function);
    expect(() => cleanup()).not.toThrow();
  });

  it("makeAudioPlayer() - SSR returns stub controls and noop cleanup", () => {
    const [controls, cleanup] = makeAudioPlayer("https://example.com/audio.mp3");
    expect(controls.play).toBeInstanceOf(Function);
    expect(controls.pause).toBeInstanceOf(Function);
    expect(controls.seek).toBeInstanceOf(Function);
    expect(controls.setVolume).toBeInstanceOf(Function);
    expect(() => cleanup()).not.toThrow();
  });

  it("createAudio() - SSR returns safe stubs with correct initial values", () => {
    const audio = createAudio("https://example.com/audio.mp3");
    expect(audio.playing()).toBe(false);
    expect(audio.volume()).toBe(1);
    expect(audio.currentTime()).toBe(0);
    expect(audio.setPlaying).toBeInstanceOf(Function);
    expect(audio.setVolume).toBeInstanceOf(Function);
    expect(audio.seek).toBeInstanceOf(Function);
  });
});

describe("createAudio() duration in SSR", () => {
  for (const [mode, render] of Object.entries(renderModes)) {
    it(`duration() renders the <Loading> fallback (${mode})`, async () => {
      const html = await render(() => {
        const audio = createAudio("https://example.com/audio.mp3");
        return inLoading(() => audio.duration());
      });
      expect(html).toContain("pending");
    });

    it(`duration() through a component-body memo renders the <Loading> fallback (${mode})`, async () => {
      const html = await render(() => {
        const audio = createAudio("https://example.com/audio.mp3");
        const value = createMemo(() => audio.duration());
        return inLoading(value);
      });
      expect(html).toContain("pending");
    });
  }
});
