---
name: solid-primitives
description: >-
  Guide for using @solid-primitives/* packages in Solid 2.0 apps and authoring or
  contributing new primitives in the solid-primitives monorepo. Covers the
  make/create/use architecture, choosing the right primitive by purpose (full
  100+ package catalog in references/catalog.md), runtime/Node-agnostic Web API
  rules, Solid 2.0 reactivity and hydration safety, companion solid-skills, and
  npm/JSR packaging and verification. Use whenever adding browser/DOM/UI/state
  primitives in a Solid 2.0 app, looking up which @solid-primitives package solves
  a task, or building, reviewing, or refactoring packages in solid-primitives.
---

# Solid Primitives

Solid Primitives (`@solid-primitives/*`, `https://primitives.solidjs.community`) is a collection of focused, composable, tree-shakable primitives for Solid 2.0. Each package wraps one browser API, reactive pattern, or headless UI concern with automatic cleanup, SSR safety, and hydration alignment.

For the full package-by-package directory, see [references/catalog.md](./references/catalog.md).

---

## Part 1 — Using Solid Primitives

### Install the Solid 2.0 line

```sh
pnpm add @solid-primitives/event-listener
```

- Published `latest` versions peer on `solid-js` `^2.0.0` and `@solidjs/web` `^2.0.0` (do not install `solid-1` tags).
- Do **not** use `@solid-primitives/fetch` or `@solid-primitives/resource` in Solid 2.0 apps — both remain on Solid 1.x. Use Solid 2.0 async memos or `@solidjs/router` `query` (`reactivity`, `router-data`).
- Check the package's `dist/*.d.ts` for exact Solid 2.0 signatures if a README snippet still shows removed 1.x APIs (e.g. `onMount` → `onSettled`).

### Naming: `make*`, `create*`, `use*`

| Prefix    | Reactivity       | Lifecycle & typical use                                                                                                                                                                                                                                                                 |
| --------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `make*`   | Non-reactive     | Attaches once, auto-cleans via `tryOnCleanup`, often returns a manual clear/stop function. Use when inputs are fixed or inside imperative code.                                                                                                                                         |
| `create*` | Reactive         | Accepts `MaybeAccessor` inputs, re-subscribes when they change, returns a Solid accessor or read-only store.                                                                                                                                                                            |
| `use*`    | Shared singleton | Shares one root/subscription across post-hydration client callers (and creates isolated hydration-safe views or per-call roots during SSR/hydration as needed, e.g. `useWindowSize`, `usePrefersDark`, `useSharedLocationState`). Use for global browser state read in many components. |

### Key Usage Patterns

- **Pass DOM refs as accessors (`() => el`):** Refs assign during element creation before mount. Pass `() => el`, not `el`, and never write a signal from a `ref` callback.
- **Trust SSR fallbacks & hydration:** Pass the best default server fallback where supported (e.g. `createMediaQuery('(min-width: 768px)', false)`), handle `null` for element geometry (`createElementSize`, `createElementBounds`), and never wrap primitives in `isHydrating()` guards.
- **Register cleanup for `makePersisted`:** Always pass an explicit `name` and pass the 4th tuple item (`dispose`) to `onCleanup(dispose)`. For client-only storage (`localStorage`/`sessionStorage`) in SSR apps, set `hydrated: true` so SSR renders the signal default and the stored value applies on the client after hydration (~45 ms). When SSR itself needs to read and emit the stored value via `getRequestEvent()`, use `cookieStorage` without `hydrated: true`.
- **Core Solid first:** Don't add a package when Solid 2.0 or `@solidjs/router` already covers it:
  - Async data / caching → async `createMemo` or router `query` (`reactivity`, `router-data`).
  - Live server push inside your own app → router `liveQuery` before `sse`/`websocket`.
  - Structured state → `createStore` / `createProjection` before `mutable` or `flux-store`.
  - Unique IDs → `createUniqueId` from `solid-js`.
  - Auth sessions/cookies → follow the `auth` skill (use `cookies` for non-sensitive preferences).

### Purpose-Based Quick Finder

| What you need                                                           | Reach for                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DOM / window / document events                                          | `event-listener`, `event-props`, `interaction` (outside click/focus)                                                                                                                                                                  |
| Element size, bounds, visibility, DOM mutations                         | `resize-observer`, `bounds`, `intersection-observer`, `mutation-observer`                                                                                                                                                             |
| Responsive breakpoints, color scheme, media queries                     | `media` (`createMediaQuery`, `createBreakpoints`, `usePrefersDark`)                                                                                                                                                                   |
| Keyboard shortcuts, held keys, focus trap, roving tabindex              | `keyboard`, `focus`, `active-element`, `list-state`                                                                                                                                                                                   |
| Mouse, pointer, touch gestures, scroll position & lock                  | `mouse`, `pointer`, `gestures`, `scroll`, `selection`                                                                                                                                                                                 |
| Overlays: popovers/tooltips, dismissable layers, drag & drop            | `floating`, `dismissable`, `drag-drop`, `cursor`                                                                                                                                                                                      |
| Forms, masks, a11y labels & announcements                               | `form`, `input-mask`, `a11y`, `controlled-signal`                                                                                                                                                                                     |
| E-commerce storefronts (cart, variants, catalog, money, markets, auth)  | `commerce` (`./shopify`, `./medusa`, `./testing`)                                                                                                                                                                                     |
| Lists: virtual scrolling, pagination, infinite scroll, masonry, sorting | `virtual`, `pagination`, `masonry`, `sortable`, `keyed`, `list`, `range`                                                                                                                                                              |
| Debounce, throttle, timers, rAF loops, task queues                      | `scheduled`, `timer`, `raf`, `queue`, `promise`                                                                                                                                                                                       |
| Animations, springs, tweens, enter/exit presence                        | `animation` (WAAPI), `presence`, `transition-group`, `spring`, `tween`                                                                                                                                                                |
| Persistence, cookies, URL/location state, cross-tab sync                | `storage`, `cookies`, `url`, `broadcast-channel`, `post-message`                                                                                                                                                                      |
| Network & realtime: WebSocket, SSE, GraphQL, online status              | `websocket`, `sse`, `graphql`, `connectivity`                                                                                                                                                                                         |
| Media & device APIs: clipboard, audio/video, camera/mic, geo, sensors   | `clipboard`, `audio`, `video`, `mediastream`, `devices`, `geolocation`, `sensors`, `orientation`, `vibrate`, `fullscreen`, `notification`, `permission`, `share`, `upload`, `filesystem`, `page-utilities`, `idle`, `favicon`         |
| Reactive data structures & state utilities                              | `collections`, `map`, `set`, `state-machine`, `history`, `static-store`, `memo`, `deep`, `destructure`, `trigger`, `rootless`, `props`, `refs`, `context`, `date`, `i18n`, `marker`, `analytics`, `workers`, `script-loader`, `utils` |

Full breakdown with key exports: [references/catalog.md](./references/catalog.md).

---

## Part 2 — Building & Contributing Primitives

When creating or modifying packages inside `solid-primitives`, follow `AGENTS.md` and `CONTRIBUTING.md` together with these rules:

### 1. Design & Runtime-Agnostic Rules

- **Node-agnostic / WinterCG-only:** Never import `node:*` modules or use `process`, `Buffer`, `require`, or `NodeJS` types in `packages/*/src`. Stick to standard Web Platform APIs (`fetch`, `Headers`, `URL`, `URLSearchParams`, `AbortController`, `Intl`, `globalThis.crypto`) so primitives work in browsers, Deno, Bun, Cloudflare Workers, and Node.
- **Layer `make*` → `create*` → `use*`:** Keep the imperative setup/teardown cleanly separable from reactive wrappers so users can compose and tree-shake.
- **Compose existing foundation packages:** Reuse `@solid-primitives/utils` (`access`, `asArray`, `tryOnCleanup`, `chain`, `noop`, `isServer`, `globalRegistry`, `MaybeAccessor`), `event-listener`, `rootless`, `scheduled`, `static-store`, `controlled-signal`, `storage`, `url`, `props`, and `refs` instead of re-implementing them.

### 2. Solid 2.0 Reactivity & Hydration Contract

- **Derive, don't sync:** Never copy one signal into another via `createEffect`. Use plain getters (preferred for cheap derivations), `createMemo`, writable `createSignal(fn)`, or `createStore(fn)` (`derived-state`, `reactivity`).
- **Async memos:** Read all reactive inputs before the first `await`, attach an `AbortController` aborted in `onCleanup`, and never cache promises across computations (`reactivity`).
- **Hydration ID alignment:** Create all shared nodes (`createSignal`, JSX-read memos, `onSettled`, `createUniqueId`) unconditionally before `if (isServer) return ...`. Mark every client-only reactive node after the guard `{ transparent: true }` (including any nested reactive nodes inside it). See `CONTRIBUTING.md#hydration-safety` and `hydration-safe-code`.
- **Real sources only:** Return Solid's real signal/memo so `refresh()` and `affects()` work. Drive client-only initial values from `onSettled` or `{ ssrSource: "client", loadingValue }` rather than exporting hydration helpers or gating on `isHydrating()`.
- **SSR state isolation:** Never store request/user state in module scope on the server; read per-request context from `getRequestEvent()` (`ssr-safe-state`). Cap any module-level pure caches.

### 3. Packaging & Verification Checklist

1. **Scaffold:** `pnpm new-package <name>` (update template `peerDependencies` to `"catalog:peer"` for `solid-js` and `@solidjs/web`, `devDependencies` to `"catalog:"`, add `deno.jsonc`, and sync `deno.lock`).
2. **Exports:** Include `"@solid-primitives/source": "./src/..."`, `"sideEffects": false`, `"type": "module"`, explicit `.ts`/`.tsx` relative imports for JSR, and `typesVersions` for subpaths. If JSX compiles to DOM `template(...)`, point `worker`/`deno`/`node` export conditions at `./dist/server/*` so `tsdown.config.ts` builds the SSR target.
3. **Tests:** Write client tests, `server.test.ts(x)`, and `hydration.test.tsx` (using `scripts/test-utils/hydration-harness.ts`). Always restore globals/cookies/storage/history in `afterEach`/`afterAll` because Vitest runs with `isolate: false`.
4. **Update this skill & catalog:** Whenever adding, removing, publishing, migrating, or changing major exports/conventions of a package, update `.agents/skills/solid-primitives/SKILL.md` and `.agents/skills/solid-primitives/references/catalog.md` in the same PR so agent guidance stays current.
5. **Verify (always build before hydration tests):**
   ```sh
   pnpm build
   pnpm lint
   pnpm format:check
   pnpm test:client
   pnpm test:ssr
   pnpm verify:manifests
   pnpm jsr:sync-versions:check
   pnpm check:peer-major
   deno ci && deno task jsr:fmt && deno publish --dry-run --check --allow-slow-types
   ```

---

## Companion `solid-skills`

| Skill                  | When to load it alongside this skill                                              |
| ---------------------- | --------------------------------------------------------------------------------- |
| `reactivity`           | Async memos, cancellation, `isPending`/`latest`, custom reactive primitives       |
| `derived-state`        | Eliminating effect-to-signal syncing and relay tears                              |
| `hydration-safe-code`  | Browser APIs during SSR, hydration mismatches, `onSettled`, `ssrSource: "client"` |
| `ssr-safe-state`       | Per-request state, `getRequestEvent()`, avoiding cross-request module state       |
| `async-boundaries`     | `<Loading>` and `<Errored>` placement for async primitives                        |
| `solid-library`        | Package exports, `solid` conditions, library bundling                             |
| `typescript`           | Solid 2.0 JSX runtime types, isolated declarations, props/refs/stores             |
| `testing`              | Vitest setup, `flush()`, splitting client and SSR test suites                     |
| `community-primitives` | App-level guidance for reaching for `@solid-primitives/*` over custom effects     |
