# @solid-primitives/post-message

## 0.1.1

### Patch Changes

- eb70fe9: fix(post-message): make createPostMessage's attach effect id-free during hydration (#1181)

  `createPostMessage` returns inert stubs on the server, but on the client the effect that attaches the channel took a hydration id, so every element rendered after the call failed to hydrate. The effect is now `transparent`, so it takes no id. `message()` still reads `undefined` while hydrating, as on the server.

- Updated dependencies [576a214]
  - @solid-primitives/utils@7.1.1

## 0.1.0

### Minor Changes

- 0e88ead: Initial release of `@solid-primitives/post-message`: `makePostMessage` and `createPostMessage` for window, iframe and `MessagePort` messaging with `allowedOrigins`, explicit `targetOrigin`, source filtering, type-narrowing validators and namespaced channels.

  Target detection is cross-origin safe: a `Window` is recognised first via the cross-origin-accessible `window` property, so `iframe.contentWindow`, `window.opener` and `window.parent` of another origin work without throwing a `SecurityError`.
