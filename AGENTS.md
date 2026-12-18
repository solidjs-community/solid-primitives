# Solid Primitives — Agent & Contributor Guide

This monorepo maintains the `@solid-primitives/*` ecosystem: small, composable, tree-shakable Solid 2.0 primitives published individually to npm and JSR.

For choosing and using primitives in apps (plus the full categorized catalog), load the workspace skill [`.agents/skills/solid-primitives/SKILL.md`](.agents/skills/solid-primitives/SKILL.md) and its [catalog](.agents/skills/solid-primitives/references/catalog.md).

## Core Principles

1. **Runtime- and Node-agnostic:** Library source (`packages/*/src`) MUST NOT import `node:*` modules or reference `process`, `Buffer`, `require`, or `NodeJS` types. Use standard Web Platform / WinterCG APIs (`fetch`, `Headers`, `URL`, `URLSearchParams`, `AbortController`, `Intl`, `globalThis.crypto`) so every package runs across browsers, Node, Deno, Bun, and edge workers.
2. **Solid 2.0 only:** Target `solid-js` `^2.0.0` and `@solidjs/web` `^2.0.0` (never `solid-js/web`, `solid-js/store`, `createResource`, `onMount`, `<Suspense>`, or `<ErrorBoundary>`). `fetch` and `resource` are the only unmigrated 1.x packages (`scripts/utils/unmigrated-packages.ts`).
3. **Composable layers (`make` → `create` → `use`):**
   - `make*`: non-reactive foundation that sets up a browser/platform API, registers `tryOnCleanup`, and returns an imperative teardown/control handle.
   - `create*`: reactive primitive accepting `MaybeAccessor` inputs and returning real Solid accessors or read-only stores.
   - `use*`: shared singleton built on `@solid-primitives/rootless` (`createHydratableSingletonRoot` / `createSingletonRoot`).
4. **80–90% scope, minimal deps:** Solve one problem cleanly. Compose existing workspace foundation packages instead of re-implementing listeners, observers, timers, or root helpers.

## Companion `solid-skills` References

When authoring, reviewing, or refactoring primitives, follow the corresponding Solid 2.0 skills alongside `CONTRIBUTING.md`:

| Area                                                                       | Skill(s) to consult                                                |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Signals, async memos, cancellation, accessors                              | `reactivity`, `derived-state`                                      |
| SSR safety & avoiding shared module-scope state                            | `ssr-safe-state`                                                   |
| Hydration IDs, `{ transparent: true }`, `onSettled`, `ssrSource: "client"` | `hydration-safe-code` + `CONTRIBUTING.md#hydration-safety`         |
| Async boundaries (`<Loading>`, `<Errored>`) & streaming                    | `async-boundaries`, `streaming`                                    |
| Library packaging, exports, TypeScript / isolated declarations             | `solid-library`, `typescript`                                      |
| Testing Solid 2.0 reactivity, SSR, and hydration                           | `testing`                                                          |
| Using `@solid-primitives/*` inside Solid 2.0 apps                          | `community-primitives`, `.agents/skills/solid-primitives/SKILL.md` |

## Hydration & SSR Standard

Follow `CONTRIBUTING.md#hydration-safety` strictly:

- **Never leak hydration concerns to users:** Do not export hydration helpers, do not gate user-facing APIs on `isHydrating()`, and do not add hydration caveats to package READMEs.
- **Keep hydration IDs aligned:** Create every shared reactive node (signals, memos read in JSX, `onSettled`, `createUniqueId`) unconditionally on both server and client _before_ `if (isServer) return ...`.
- **Mark client-only reactive nodes `{ transparent: true }`:** Every `createEffect`, `createRenderEffect`, `createMemo`, `createSignal(fn)`, `createRoot`, etc. created after `if (isServer) return ...` MUST pass `{ transparent: true }`, and any id-taking node created inside a transparent node must also be transparent.
- **Hand Solid core a real source:**
  - Component-scoped browser state: initialize a real `createSignal(serverFallback)` and update it in an unconditional `onSettled(...)`, OR use `createMemo` / `createSignal(fn)` with `{ ssrSource: "client", loadingValue }`.
  - Module-level singletons: when state must remain shared across hydrating consumers (e.g. writable shared state or a single listener), keep one shared subscription with a per-consumer signal + `onSettled` view (see `packages/keyboard`). Use `createHydratableSingletonRoot` from `@solid-primitives/rootless` only when isolated per-call roots during SSR/hydration are acceptable (hydrating callers keep their own root rather than switching to the singleton).
  - Always return the real Solid signal/memo directly so `refresh()` and `affects()` work.
- **Avoid unnecessary memos:** Prefer a plain getter function (`() => obj().field`) over `createMemo` for cheap field reads.
- **No cross-request SSR leaks:** Never store request/user state in module-scope variables on the server; read per-request context from `getRequestEvent()` (`@solidjs/web`). Bound any module-level pure caches (e.g. `Intl.NumberFormat`).

## Foundational Workspace Packages to Reuse

Before writing boilerplate inside a new or updated primitive, check these workspace building blocks:

- `@solid-primitives/utils`: `access`, `asArray`, `accessArray`, `tryOnCleanup`, `chain`, `noop`, `isServer`, `isClient`, `globalRegistry`, `MaybeAccessor`, `withAccess`, `./immutable`, `./colors`.
- `@solid-primitives/event-listener`: `makeEventListener`, `createEventListener`, `createEventSignal`.
- `@solid-primitives/rootless`: `createHydratableSingletonRoot`, `createSingletonRoot`, `createSubRoot`, `createRootPool`.
- `@solid-primitives/scheduled`: `debounce`, `throttle`, `createDebounced`, `createThrottled`.
- `@solid-primitives/static-store`: `createStaticStore` for fixed-shape reactive objects without proxy overhead.
- `@solid-primitives/controlled-signal`: `createControllableSignal` for controlled/uncontrolled component state.
- `@solid-primitives/storage`: `cookieStorage` (SSR-aware via `getRequestEvent()`), `makePersisted`.
- `@solid-primitives/url`: `createLocationState`, `useSharedLocationState`.
- `@solid-primitives/props` & `@solid-primitives/refs`: `combineProps`, `mergeRefs`, `resolveElements`.
- `@solid-primitives/a11y`, `@solid-primitives/focus`, `@solid-primitives/dismissable`, `@solid-primitives/floating`: headless UI interaction primitives.

## Package Layout & Packaging Rules

Each package lives in `packages/<name>/`:

```text
packages/<name>/
├── src/           # TypeScript source (ESM, explicit .ts/.tsx relative imports for JSR)
├── test/          # Vitest client tests, server.test.ts(x), hydration.test.tsx
├── stories/       # Storybook demos (optional)
├── package.json   # Exports map, peerDependencies ("catalog:peer"), tsdown entry
├── deno.jsonc     # JSR manifest (version synced with package.json)
├── tsconfig.json
└── README.md
```

- **Scaffolding:** `pnpm new-package <name>` copies `template/`. Immediately update `peerDependencies` to `"solid-js": "catalog:peer"` and `"@solidjs/web": "catalog:peer"` (if used), `devDependencies` to `"catalog:"`, add `deno.jsonc`, and register the package in `deno.lock` (`deno install` followed by `pnpm i`).
- **Exports & types:** Always include `"@solid-primitives/source": "./src/..."` in `exports` for workspace dev/tests, `"sideEffects": false`, `"type": "module"`, and `typesVersions` for any subpath exports. Keep public exports explicitly typed so both `tsdown` (`dts: true`) and JSR (`deno publish --dry-run --check`) pass cleanly.
- **JSX packages with DOM templates:** If a package compiles JSX into `template(...)` calls, point `"worker"`, `"deno"`, and `"node"` export conditions to `./dist/server/*`. `tsdown.config.ts` auto-detects those packages and builds their SSR output into `dist/server/`.
- **Keep the skill file & catalog updated:** Whenever adding, removing, publishing, migrating (Solid 1.x → 2.0), or significantly changing a package's public API or repo conventions, update [`.agents/skills/solid-primitives/SKILL.md`](.agents/skills/solid-primitives/SKILL.md) (quick finder / authoring rules) and [`.agents/skills/solid-primitives/references/catalog.md`](.agents/skills/solid-primitives/references/catalog.md) in the same PR.

## Testing & Verification Commands

Run from the repository root:

```sh
pnpm build                    # Build all packages via tsdown (REQUIRED before hydration tests)
pnpm lint                     # Oxlint (--max-warnings 0 on packages/*/src)
pnpm format:check             # Prettier check (pnpm format to fix)
pnpm test:client              # Full client Vitest suite (configs/vitest.config.ts)
pnpm test:ssr                 # Full SSR Vitest suite (--mode ssr)
pnpm verify:manifests         # Validate packed package.json exports, dist imports & peer deps
pnpm jsr:sync-versions:check  # Confirm deno.jsonc matches package.json versions
pnpm check:peer-major         # Confirm Solid 2.0 peer dependency consistency
deno ci && deno task jsr:fmt && deno publish --dry-run --check --allow-slow-types
```

Targeted test runs:

```sh
pnpm vitest run -c ./configs/vitest.config.ts packages/<name>
pnpm vitest run -c ./configs/vitest.config.ts --mode ssr packages/<name>
```

### Testing Gotchas

- **Rebuild before hydration tests:** `scripts/test-utils/hydration-harness.ts` (`expectPrimitiveHydrates`, `renderHydrationRoundTrip`) and `staged-stream-harness.ts` run the SSR half in a real subprocess importing built `dist/`, while the client half imports `src/`. Running hydration tests against stale `dist/` causes false hydration mismatches.
- **Shared Vitest worker (`isolate: false`):** Tests share globals across files in the same worker. Always restore `vi.stubGlobal(...)` (`afterAll(() => vi.unstubAllGlobals())`), `document.cookie`, `localStorage`, `window.*` mocks, and `history.replaceState(null, "", "/")` in teardown hooks.
- **Flush reactive state explicitly:** Solid 2.0 batches effects; call `flush()` from `solid-js` before asserting on reactive updates.
