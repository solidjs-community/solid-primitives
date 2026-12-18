import { createComponent, createMemo, Loading } from "solid-js";
import { renderToStream, renderToString } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import {
  makeVideo,
  makeVideoPlayer,
  createVideo,
  createVideoPlayer,
  makeVideoFrameCallback,
  createVideoFrameCallback,
} from "../src/index.js";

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
  it("makeVideo() returns stub player and noop cleanup", () => {
    const [player, cleanup] = makeVideo("https://example.com/clip.mp4");
    expect(player).toBeDefined();
    expect(cleanup).toBeInstanceOf(Function);
    expect(() => cleanup()).not.toThrow();
  });

  it("makeVideoPlayer() returns stub controls and noop cleanup", () => {
    const [controls, cleanup] = makeVideoPlayer("https://example.com/clip.mp4");
    expect(controls.play).toBeInstanceOf(Function);
    expect(controls.pause).toBeInstanceOf(Function);
    expect(controls.seek).toBeInstanceOf(Function);
    expect(controls.setVolume).toBeInstanceOf(Function);
    expect(controls.setMuted).toBeInstanceOf(Function);
    expect(controls.setPlaybackRate).toBeInstanceOf(Function);
    expect(controls.setLoop).toBeInstanceOf(Function);
    expect(() => cleanup()).not.toThrow();
  });

  it("createVideo() returns safe stubs with correct initial values", () => {
    const video = createVideo("https://example.com/clip.mp4");
    expect(video.playing()).toBe(false);
    expect(video.currentTime()).toBe(0);
    expect(video.ended()).toBe(false);
    expect(video.seeking()).toBe(false);
    expect(video.error()).toBeNull();
    expect(video.setPlaying).toBeInstanceOf(Function);
    expect(video.seek).toBeInstanceOf(Function);
  });

  it("createVideoPlayer() returns safe stubs with correct initial values", () => {
    const video = createVideoPlayer("https://example.com/clip.mp4");
    expect(video.playing()).toBe(false);
    expect(video.currentTime()).toBe(0);
    expect(video.ended()).toBe(false);
    expect(video.seeking()).toBe(false);
    expect(video.error()).toBeNull();
    expect(video.volume()).toBe(1);
    expect(video.muted()).toBe(false);
    expect(video.playbackRate()).toBe(1);
    expect(video.loop()).toBe(false);
    expect(video.buffered()).toBeUndefined();
    expect(video.readyState()).toBe(0);
    expect(video.videoWidth()).toBe(0);
    expect(video.videoHeight()).toBe(0);
    expect(video.setPlaying).toBeInstanceOf(Function);
    expect(video.setVolume).toBeInstanceOf(Function);
    expect(video.setMuted).toBeInstanceOf(Function);
    expect(video.setPlaybackRate).toBeInstanceOf(Function);
    expect(video.setLoop).toBeInstanceOf(Function);
  });

  it("makeVideoFrameCallback() returns a stopped state and noop start/stop", () => {
    const [running, start, stop] = makeVideoFrameCallback({} as HTMLVideoElement, () => {});
    expect(running()).toBe(false);
    expect(() => start()).not.toThrow();
    expect(() => stop()).not.toThrow();
  });

  it("createVideoFrameCallback() returns a stopped state and noop start/stop", () => {
    const [running, start, stop] = createVideoFrameCallback(
      () => ({}) as HTMLVideoElement,
      () => {},
    );
    expect(running()).toBe(false);
    expect(() => start()).not.toThrow();
    expect(() => stop()).not.toThrow();
  });
});

describe("duration() in SSR", () => {
  for (const [mode, render] of Object.entries(renderModes)) {
    it(`createVideo() duration() renders the <Loading> fallback (${mode})`, async () => {
      const html = await render(() => {
        const video = createVideo("https://example.com/clip.mp4");
        return inLoading(() => video.duration());
      });
      expect(html).toContain("pending");
    });

    it(`createVideo() duration() through a component-body memo renders the <Loading> fallback (${mode})`, async () => {
      const html = await render(() => {
        const video = createVideo("https://example.com/clip.mp4");
        const value = createMemo(() => video.duration());
        return inLoading(value);
      });
      expect(html).toContain("pending");
    });
  }

  for (const [mode, render] of Object.entries(renderModes)) {
    it(`createVideoPlayer() duration() renders the <Loading> fallback (${mode})`, async () => {
      const html = await render(() => {
        const video = createVideoPlayer("https://example.com/clip.mp4");
        return inLoading(() => video.duration());
      });
      expect(html).toContain("pending");
    });

    it(`createVideoPlayer() duration() through a component-body memo renders the <Loading> fallback (${mode})`, async () => {
      const html = await render(() => {
        const video = createVideoPlayer("https://example.com/clip.mp4");
        const value = createMemo(() => video.duration());
        return inLoading(value);
      });
      expect(html).toContain("pending");
    });
  }
});
