---
"@solid-primitives/utils": minor
---

Add `readClientOnly`, a server stub for accessors whose value only exists in the browser. It suspends the way Solid's `ssrSource: "client"` sources do: `<Loading>` renders its fallback during SSR (`renderToString` and `renderToStream`) and the client renders the value after hydration. It replaces `throw new NotReadyError("message")`, which crashes the server renderer because `NotReadyError`'s argument is the pending source, not a message.
