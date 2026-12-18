---
"@solid-primitives/utils": patch
---

Add internal `readClientOnly` server stub for sibling primitives whose values only exist in the browser. It suspends the way Solid's `ssrSource: "client"` sources do (`<Loading>` renders its fallback during SSR and the client renders the value after hydration), replacing `throw new NotReadyError("message")` which crashes the server renderer.
