# Contributing to Solid Primitives

:+1::tada: Thank you for checking out the project and wanting to contribute! :tada::+1:

## Contribution Process

Solid Primitives strives to provide idiomatic Solid principles but also allow room for innovation and experimentation. In a growing community many opinions and patterns merge together to produce a de facto standard. Managing opinions and expectations can be difficult. As a result, in November 2021 Solid Primitives implemented a ratification/approval tracking process roughly modelled on [TC39 Proposal Stage Process](https://tc39.es/process-document/). The following summarizes these stages briefly:

| Stage | Description                 |
| ----- | --------------------------- |
| X     | Deprecated or rejected      |
| 0     | Initial submission          |
| 1     | Demonstrations and examples |
| 2     | General use (experimental)  |
| 3     | Pre-shipping (final effort) |
| 4     | Accepted/shipped            |

Any primitive Stage 0-1 should be used with caution and with the understanding that the design or implementation may change. Beyond Stage 2 we make an effort to mitigate changes. If a primitive reaches Stage 2 it's likely to remain an official package with additional approvement until fully accepted and shipped.

## Design Maxims

Other frameworks have large and extremely well established ecosystems. Notably React which has a vast array of component and hooks. The amount of choice within the ecosystem is great but often these tools are built as one-offs resulting in often un-tested logic or are designed with narrow needs. Over time the less concise these building blocks are the more they tend to repeat themselves. Our goal with Primitives is to bring the community together to contribute, evolve and utilize a powerful centralize primitive foundation.

All our primitives are meant to be consistent and sustain a level of quality. We guarantee that each is created with the utmost care. Our primitives are:

1. Documented and follow a consistent style guide
2. Be well tested
3. Small, concise and practical as possible
4. A single primitive for a single purpose
5. No dependencies or as few as possible
6. SSR safe entries (or short-circuits where needed) provided
7. Wrap base level Browser APIs
8. Should be progressively improved for future features
9. Be focused on composition vs. isolation of logic
10. Community voice and needs guide road map and planning
11. Strong TypeScript support
12. ESM (no more CJS support)
13. Solid performance!

## Basic and Compound Primitives

Each primitive is designed with composition in mind. A major rule in designing our primitives is deciding that the interface of primitives should be composable or segmented. For this reason every API is intricately studied and considered to be composed (stacked with features) or decomposed into smaller units. Designing our primitives in this manner allows for better tree-shaking and extendable complexity only as needed. You should only ship what you have to by picking from existing primitives as your foundational building blocks.

Much of the design decisions in naming are best described in the [7 Lessons to Outlive React](https://www.youtube.com/watch?v=yLgq-Foc1EE&t=502s) talk by [swyx](https://www.swyx.io). We strive to follow a similar design pattern promoted by the React core team.

### `make` (non-reactive) vs `create` (reactive)

Solid uses the `create` prefix to define a primitive that provides reactive utility. Solid Primitives reinforces this pattern but in an effort to enhance composability we have also introduced the `make` prefix for identifying non-reactive foundation primitives. Having a non-reactive alternative means that the primitive does the bare essentials such as cleaning up events or interupting a process. ie. `makeTimer` will create and clean-up the scheduler, providing only a clear method. createTimer provides a properly reactive primitive that composes it.

### Managing Primitive Complexity

Solid Primitives is mostly about supplying 80-90% of the common-use cases for the end-user. We prefer to be less prescriptive than other hook libraries such as VueUse and supply granular solutions as opposed to monolithic primitives. The remaining 10-20% of complex use cases are likely not to be covered with this library. This is on purpose to limit the potential of bloat and extended complexity. This project strives to provide foundations and not cumulative solutions. We expect the broader ecosystem will fill the remaining need as further composition to this projects effort. This allows for just the right amount of prescription and opinion.

### Hydration Safety

Hydration only matters in server-rendered apps, but a primitive can't know whether it runs in one, so every primitive follows the same rules. They cost nothing in client-only apps and add no work on the server.

**Why it matters.** While hydrating, Solid matches server-rendered elements to the client by hydration ids, handed out in creation order by each owner. Every reactive node takes one, on the server and on the client alike: `createMemo`, `createEffect`, `createRenderEffect`, `createTrackedEffect`, `onSettled`, `createRoot`, `createSignal(fn)`/`createOptimistic(fn)`, `createStore(fn)`/`createProjection`/`createOptimisticStore(fn)`, `mapArray`/`repeat`, `createErrorBoundary`, `createUniqueId`, and anything that calls one of them (including other primitives). `createReaction` takes one on the client each time its `track()` runs, and none on the server. Plain `createSignal(value)`, `onCleanup`, `untrack` and `getOwner` take none. If a primitive creates more id-taking nodes on the client than on the server — the classic case is `if (isServer) return stub` before a `createEffect` — every element rendered after it misses its server-rendered twin and stays dead after hydration (#1181).

Solid also doesn't patch the DOM when a value differs during hydration: whatever the client computes while hydrating has to match what the server rendered, or the page silently keeps showing the server's version (or, for structure, fails to hydrate).

**The two invariants.** For every exported primitive, every argument shape and every browser:

1. **Ids** — the server and the hydrating client create the same number of id-taking nodes, in the same order.
2. **Values** — a reader claiming server DOM sees the value that produced that DOM. Once its own claim finishes, it can observe the current client value, even if the source never changes again. Readers that are already interactive keep seeing live state while other parts of the page hydrate. (`scripts/test-utils/reader-scenario.ts` checks this against a real, staged stream; #1199.)

**The standard: server stub, transparent client.** Sort each reactive node a primitive creates into one of two kinds:

- **Shared** — the server needs it to render: a memo read in JSX, anything that renders JSX or decides structure, `createUniqueId`, or a call to another primitive that creates such nodes. Create it on both sides, normally, before the `isServer` guard.
- **Client-only** — it exists only to talk to the DOM or a browser API: listeners, observers, timers, effects that apply state to elements, and memos only those effects read. Create it only on the client, after the `isServer` guard, with `{ transparent: true }`:

```ts
export function createThing(target: Accessor<Element | undefined>): Accessor<boolean> {
  if (isServer) return () => false; // stub: no reactive nodes at all
  // Returned value: a plain signal (takes no id) that starts at the server stub's value. Created
  // unowned, since the stub creates no signal (rule 8).
  const [active, setActive] = runWithOwner(null, () => createSignal(false));
  createEffect(
    target,
    el => {
      /* attach a listener to el, call setActive */
    },
    { transparent: true }, // client-only: takes no hydration id
  );
  return active;
}
```

A `transparent` node takes no hydration id (it shares its parent's) and computes from live values during hydration. Outside hydration it is a no-op, so client-only apps pay nothing; and the server creates no nodes at all, so it does less work than creating placeholders. `createEffect`, `createRenderEffect`, `createMemo`, `createSignal(fn)`, `createOptimistic(fn)`, `createReaction` and `createRoot` accept it (since `solid-js` 2.0.0); `createTrackedEffect` honours it too, though its option type doesn't declare it. The server honours it only for `createMemo` and `createRoot`; effects, `createTrackedEffect`, `createSignal(fn)` and `createOptimistic(fn)` always take an id there. That's why transparent nodes belong behind the guard: there the server never creates them.

The rules that follow from it:

1. **Guard first, stub on the server.** Put `if (isServer) return stub` before the first client-only node, and keep the stub free of reactive nodes unless they are shared nodes the client creates too, in the same order. Don't create server placeholders (`createOwner()`, `createEffect(noop, noop)`) to balance client-only nodes; make the client nodes transparent instead.
2. **Every node after the guard is `{ transparent: true }`.** That includes nodes created by other primitives you call there, so after the guard only call primitives whose client path creates nothing but transparent nodes (or none), like `createEventListener`. A primitive that creates shared nodes — `createUniqueId`, a memo read in render, `createDerivedStaticStore` and other memo-backed helpers, anything that renders JSX — keeps the invariant only if it runs on both sides: call it before the guard.
3. **No `onSettled` after the guard.** It takes no options, so under an owner it always takes an id (it takes none only when unowned, or inside an `onSettled`/`createTrackedEffect` callback, where it falls back to a one-shot callback). Use `onClientSettled(fn)` from `@solid-primitives/utils` (the same node, transparent), or `afterHydration(fn)` when `fn` reads layout. Like any effect, `onClientSettled` can't be called inside an `onSettled` or `createTrackedEffect` callback (Solid throws in development); use `onSettled` there.
4. **Serve the server's value to claiming readers only.** A returned accessor that may be read while rendering must read the stub's value where it is read to claim server DOM, and the live value everywhere else (invariant 2). Return a real source that does this through Solid's own hydration machinery:
   - **A value that goes live after hydration starts:** a plain signal created with the server's value when created while claiming (`isHydrating()`), and set to the live one from `onClientSettled`, after that hydration pass (see `createNetworkInformation` in `packages/connectivity`). A signal written after hydration started reaches claiming readers as Solid's snapshot of its server-time value and replays to them afterwards. A transparent memo over such signals works the same (see `createKeyHold` in `packages/keyboard`).
   - **Async values:** a memo created on both sides with `ssrSource: "client"`, declaring the server's value as `loadingValue` when created on the server or while claiming (see `createWorkerQuery` in `packages/workers`).

   Both keep `refresh()` and `affects()` working. Don't suspend (throw `NotReadyError`) where the server returned a value, and don't gate on `sharedConfig.hydrating` or `isHydrationInProgress()`: they're page-wide, so a fresh client-only mount would be treated as claiming while an unrelated boundary is pending. Known gaps, tracked in #1199: a source that is already live before `hydrate()` (created in a module-level root) has no snapshot of the server's value, so claiming readers get the live value and the server's text stays; and a boundary component that reads such a value untracked in its body makes Solid discard that boundary's server DOM and render it again. Where a primitive serves the server's value itself, read the live source first, then serve the server's value only while `isHydrating()`, and call `createHydrationEndTracker()` (internal to `@solid-primitives/utils`) in that branch so the reader re-runs once hydration ends even if the source never changes again: a streamed boundary already gets the server's value from Solid's snapshots, and interactive readers stay live while it is pending. Don't gate on `createHydrationSettled`: it waits for the whole page, so interactive readers lag behind while a boundary is pending. Only `@solid-primitives/intersection-observer` still uses it, until #1199. `afterHydration` (one frame later) is for values read from layout. A pending value that has served the server's value must keep serving it until the real value arrives: don't switch its readers to pending, since inside a revealed `<Loading>` Solid holds the effects of a pending update, so a value one of them produces (an observer it starts, say) never arrives. See `isVisible` in `packages/intersection-observer`.

5. **Nodes inside transparent nodes must be transparent too.** A transparent node's children take ids from its parent, so a transparent memo or effect that creates anything id-taking inside itself (a non-transparent memo, effect or root, `createUniqueId`, JSX) still shifts ids.
6. **When a node can't be transparent**, client-only: `createStore(fn)`, `createProjection`, `createOptimisticStore(fn)`, `mapArray`/`repeat` and `createErrorBoundary` take no such option. Either restructure (a transparent memo or effect writing into a plain `createStore(value)`), or create them in a detached root, which takes no id and neither does anything inside it: `const dispose = runWithOwner(null, () => createRoot(dispose => { /* ... */ return dispose; }))` followed by `onCleanup(dispose)`. A detached root doesn't see the caller's context, and has no hydration id to hand out, so nothing inside it may render JSX or call `createUniqueId` (Solid throws while hydrating). Primitives that build owner trees the server renders — components, per-item roots, context providers — must create the same tree on both sides instead.
7. **Feature detection goes after the guard.** A client-only path may bail out when an API is missing (`if (!("vibrate" in navigator)) return`), because its nodes take no ids either way. Never let browser support decide whether a shared node is created.
8. **Plain signals have a second identity, under deferred hydration.** When Solid's server-components runtime defers hydration, it also names each plain `createSignal(value)` and plain `createStore(value)` root by its position under the nearest id-bearing owner (`<owner id>~<n>`, counted like child ids; transparent owners defer to their parent), on the server and on the client, and uses those names to route writes to the readers it deferred. Plain signals take no hydration id, but this count must still match: a plain signal or store the client creates and the server stub doesn't shifts the names of every plain signal created after it in the same component. Create client-only ones unowned: `runWithOwner(null, () => createSignal(false))`. The utils helpers (`createHydrationSettled`, `createHydrationEndTracker`) already do.
9. **Keep returned sources refreshable.** `refresh(x)` and `affects(x)` need the source accessor Solid created (`createMemo`, `createSignal`, `createStore(fn)`, `createProjection`); a wrapper function around it throws `INVALID_REFRESH_TARGET`/`INVALID_AFFECTS_TARGET`. If a primitive returned a source before, keep returning one (rule 4's preferred patterns do). Don't copy Solid's private properties onto a getter to make it pass: Solid would then refresh one node while the getter reports another value. The few gated getters that still do are being replaced (#1199).
10. **Prefer a plain getter over `createMemo`** when a derived value is cheap to recompute (a handful of object fields, a short string). It avoids a node altogether.

**Test it.** Any primitive with a client-only path, or that returns a value meant to be read in a render body, gets a hydration test using [`scripts/test-utils/hydration-harness.ts`](scripts/test-utils/hydration-harness.ts). `expectPrimitiveHydrates({ imports, setup, body?, inspect? }, import.meta.dirname)` renders `setup` in a component, followed by a sibling element, through a real server render and hydration, and asserts that hydration logged nothing and that the sibling hydrated. Cover every argument shape that changes the code path (accessor vs plain target, each overload), and read every returned accessor in `body` the way its docs show (inside `<Show>`/`<Loading>` where they suggest it), checking the rendered result in `inspect` — the console check catches shifted ids, not a value that silently stayed at the server's. See `packages/pointer/test/hydration.test.tsx` and `packages/intersection-observer/test/hydration.test.tsx`. For anything more custom, `renderHydrationRoundTrip()` gives you the raw round trip: the server half renders in a real `node` subprocess, so `@solid-primitives/*` and `@solidjs/web` resolve to their published `dist` builds exactly as an installed consumer gets them (not this monorepo's `@solid-primitives/source` workspace alias), and the client half hydrates in-process. Don't rely on comparing `createUniqueId()` output alone: when ids shift, that text often still matches while every later element misses its key.

**Rebuild before trusting a result.** The harness's server half resolves the target package's published `dist`, but its client half resolves workspace `src` (through this monorepo's own alias). If you edit a package's `src` without rebuilding `dist`, the two halves are running genuinely different code, which can desync owner-id allocation for real and produce a false-positive "unclaimed server-rendered node" warning that has nothing to do with the hazard under test. Run `pnpm -w build` (or scope it to the packages you touched) before running a hydration test that depends on your changes.

## NPM Release and Repository Structure

Solid Primitives is a large and growing project and the way we manage and release updates has been setup to suit the projects scope. The approach we've taken with organizing our packages and npm releases is more granular than other projects such as VueUse which ship all updates in a single release.

There are a number of benefits to this including small download sizes, reducing bloat and not shipping experimental/unnecessary primitives that users don't need or want locally. This does mean a bit more effort to install precisely what you need. As a team we've decided that this tradeoff is beneficial and valuable.

## Tooling

### Package Management

This repository is a monorepo managed by [**pnpm workspaces**](https://pnpm.io/workspaces) which means that you need to install [**pnpm**](https://pnpm.io/installation) to work on it. If you don't have it installed, you can install it with `npm install -g pnpm`.

If this is your first time pulling the repository onto a local branch, then run `pnpm install` to install all the dependencies and build all the local packages — this is important because all of the workspace packages are linked together. Furthermore, you should run `pnpm install` whenever you pull from the main branch. If you experience any further issues, try removing the `node_modules` folder (`rm -Force -Recurse .\node_modules\` or `rm -rf node_modules/`) and reinstalling the dependencies.

### Formatting and Linting

We use [**eslint**](https://eslint.org/) and [**prettier**](https://prettier.io/) to lint and format the code. You can run `pnpm lint` to check for linting errors and `pnpm format` to format the code.

Having them installed and enabled in your editor is not required but should help you in the development process.

### Operating System

This repository should work on any operating system, but if any issues arise, you might try using [**Gitpod**](https://gitpod.io) to quickly spin up a fresh remote development environment.

### Root CLI Helpers

Available node scripts for managing packages and creating new ones:

- `pnpm run new-package name-of-your-package` - A helper to create a new package based on a template.
- `pnpm run build` - Builds all the packages.
- `pnpm run test` - Tests all packages.
- `pnpm run lint` - Lints all packages.
- `pnpm run format` - Formats all packages.
- `pnpm run measure name-of-the-package` - Measures the bundle size of the package.

### Package CLI Helpers

Every package has its own set of scripts that you can run with `pnpm run`:

- `pnpm run dev` - Starts a development playground for the package.
- `pnpm run build` - Builds the package.
- `pnpm run test` - Tests the package.
- `pnpm run test:ssr` - Tests the package in SSR mode.

## Planned Primitives

### Display & Media

- createDragAndDrop

### Device

- createBattery

### Browser

- createHistory
- createWebShare (https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share)
- createLocale

### Network

- createNotification
- createPush
- createConnectionObserver

### Inputs

- createGesture ([in progress](https://github.com/solidjs-community/solid-primitives/tree/main/packages/gestures))
- createCompositionObserver (CompositionEvent observer)
- createForm
- createInput
- createTouch

### Utilities

- createWorker ([in progress](https://github.com/solidjs-community/solid-primitives/tree/main/packages/workers))
- createQueue
- createEffectWhen
