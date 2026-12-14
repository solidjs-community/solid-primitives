---
"@solid-primitives/video": patch
---

fix(video): keep later siblings hydrating and render configured options on the server (#1181)

`createVideo`/`createVideoPlayer` with an accessor source and `createVideoFrameCallback` created client-only effects that took hydration ids the server never handed out, so every element rendered after them failed to hydrate. Those effects are now `transparent`. `createVideoPlayer`'s server stub also reports the `volume`, `muted`, `playbackRate` and `loop` options instead of the browser defaults, so it renders the same values the client reads while hydrating.
