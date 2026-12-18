---
"@solid-primitives/jsx-tokenizer": patch
---

fix(jsx-tokenizer): document how to render token fallbacks so they hydrate (#1181)

Inserting the tokens returned by `resolveTokens` straight into JSX renders each fallback under a different owner on the server than on the hydrating client, so the fallbacks miss their server-rendered elements and stay inert. The README now resolves them with Solid's `children()` first, which renders them in the same place on both sides. Rendering from `token.data` was already safe.
