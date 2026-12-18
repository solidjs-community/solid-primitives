# Solid Primitives Catalog

Complete breakdown of packages in `@solid-primitives/*` organized by purpose. Import from `@solid-primitives/<name>`. Online docs: `https://primitives.solidjs.community/package/<name>`.

> **Status notes**
>
> - All packages below target Solid 2.0 (`solid-js` `^2.0.0`, `@solidjs/web` `^2.0.0`) unless marked `[solid-1]`.
> - Packages marked `[unreleased]` exist in this monorepo (`0.0.0`) and are not yet published to npm.
> - Do not use `fetch` or `resource` in Solid 2.0 apps (see **Unmigrated / Internal** at the bottom).

---

## Animation

- **`animation`** — Web Animations API (WAAPI) wrappers, scroll/view timelines, FLIP, stagger, and groups (`makeAnimate`, `createAnimate`, `makeScrollAnimation`, `createScrollAnimation`, `makeViewAnimation`, `createViewAnimation`).
- **`presence`** — Animate mount/unmount presence of an element driven by reactive data (`createPresence`).
- **`raf`** — `requestAnimationFrame` loops, frame-rate targeting, and elapsed milliseconds (`createRAF`, `createMs`, `targetFPS`, `useGlobalRAF`, `createScheduledLoop`).
- **`spring`** — Spring physics interpolation (`createSpring`, `createDerivedSpring`).
- **`transition-group`** — Reactive enter/exit transitions for switching items or lists (`createSwitchTransition`, `createListTransition`).
- **`tween`** — Time-based easing/tween interpolation (`createTween`).

## Browser APIs

- **`broadcast-channel`** — Cross-tab / same-origin messaging via Broadcast Channel API (`makeBroadcastChannel`, `createBroadcastChannel`).
- **`clipboard`** — Read/write system clipboard with fallbacks (`copyClipboard`, `writeClipboard`, `createClipboard`, `createCopyToClipboard`).
- **`event-listener`** — Declarative and imperative DOM/window/document event listeners (`makeEventListener`, `createEventListener`, `createEventSignal`, `createEventListenerMap`, `WindowEventListener`, `DocumentEventListener`).
- **`event-props`** — Reactive object of event handlers to spread onto JSX (`createEventProps`).
- **`favicon`** — Reactive document favicon, frame animations, and badges (`makeFavicon`, `createFavicon`, `createFaviconAnimation`, `createFaviconBadge`).
- **`fullscreen`** — Fullscreen API wrapper and directive (`makeFullscreen`, `createFullscreen`, `fullscreen`).
- **`geolocation`** — Query and watch user geolocation, plus distance/radius helpers (`makeGeolocation`, `createGeolocation`, `createGeolocationWatcher`, `createDistance`, `createWithinRadius`).
- **`interaction`** — Detect pointer/focus interactions outside an element and inert background subtrees (`makeInteractOutside`, `createInteractOutside`, `ariaHideOutside`, `createHideOutside`, `makeInertOthers`).
- **`mediastream`** — Camera, microphone, screen capture streams and audio amplitude (`createStream`, `createScreen`, `createAmplitudeStream`, `createMediaPermissionRequest`).
- **`mutation-observer`** — Observe DOM attribute, child, and subtree mutations (`createMutationObserver`).
- **`notification`** — Browser Notifications API with reactive permission state (`makeNotification`, `createNotification`, `createNotificationPermission`).
- **`permission`** — Query browser Permissions API state (`createPermission`).
- **`storage`** — Reactive `localStorage`, `sessionStorage`, SSR-aware `cookieStorage`, persistence wrapper, cross-tab sync, and `./tauri` adapter (`makePersisted`, `cookieStorage`, `multiplexStorage`, `storageSync`, `messageSync`).
- **`timer`** — Timeouts, intervals, pausable timers, and polled memos (`makeTimer`, `createTimer`, `createTimeoutLoop`, `createPolled`, `createIntervalCounter`, `makePausableTimer`).
- **`upload`** — File picker, drag-and-drop dropzone, and upload helpers (`createFilePicker`, `createDropzone`, `createFileUploader`).
- **`url`** — Reactive `window.location`, `URL`, and `URLSearchParams` with SSR fallback support (`createLocationState`, `useSharedLocationState`, `updateLocation`, `setLocationFallback`, `createURL`, `createURLRecord`).
- **`workers`** — Web Workers, worker pools, reactive workers, and async worker queries (`createWorker`, `createWorkerPool`, `createWorkerQuery`, `createReactiveWorker`, `./worker`).

## Control Flow

- **`context`** — Typed context providers, optional/layered contexts, and multi-provider composition (`createContextProvider`, `createOptionalContextProvider`, `createLayeredContext`, `MultiProvider`).
- **`jsx-tokenizer`** — Tokenize custom JSX children for declarative DSLs/compound components (`createTokenizer`, `createToken`, `resolveTokens`).
- **`keyed`** — Keyed array, object entries, Map, and Set control flow (`keyArray`, `Key`, `Entries`, `MapEntries`, `SetValues`).
- **`list`** — Reactive list iteration alternative to `<For>` (`listArray`, `List`).
- **`range`** — Reactive numeric range primitives and components (`createNumericRange`, `repeat`, `mapRange`, `indexRange`, `Repeat`, `IndexRange`).
- **`refs`** — Merge refs and resolve projected JSX elements (`mergeRefs`, `resolveElements`, `resolveFirst`, `Ref`, `Refs`).

## Display & Media

- **`audio`** — Audio playback and player controls (`makeAudio`, `makeAudioPlayer`, `createAudio`).
- **`bounds`** — Reactive element bounding box (`x`, `y`, `width`, `height`, `top`, `left`, …) (`createElementBounds`).
- **`devices`** — Enumerate and filter media input/output devices (`createDevices`, `createMicrophones`, `createSpeakers`, `createCameras`).
- **`filesystem`** — Sync, async, and virtual file system abstractions (`createFileSystem`, `createSyncFileSystem`, `createAsyncFileSystem`, `makeVirtualFileSystem`).
- **`idle`** — Detect user inactivity and idle timeouts (`createIdleTimer`).
- **`intersection-observer`** — Element viewport intersection and visibility tracking (`createIntersectionObserver`, `createViewportObserver`, `createVisibilityObserver`).
- **`media`** — Media queries, responsive breakpoints, and preferred color scheme (`makeMediaQueryListener`, `createMediaQuery`, `createBreakpoints`, `usePrefersDark`).
- **`page-utilities`** — Document visibility state and page-leave navigation blockers (`createPageVisibility`, `usePageVisibility`, `makePageLeave`, `createPageLeaveBlocker`).
- **`resize-observer`** — Element resize observer, window size, and visual viewport (`createResizeObserver`, `createWindowSize`, `createVisualViewport`, `createElementSize`).
- **`styles`** — Reactive CSS unit/style measurements (`createRemSize`).
- **`video`** — HTML video playback controls and `requestVideoFrameCallback` (`makeVideo`, `createVideo`, `createVideoPlayer`, `createVideoFrameCallback`).

## Inputs & Interaction

- **`a11y`** — Accessibility primitives: labeled form control groups, live-region announcements, ARIA helpers (`createFormControl`, `createFormControlInput`, `useFormControl`, `makeAnnounce`, `createAnnounce`).
- **`active-element`** — Reactive `document.activeElement` (`createActiveElement`).
- **`focus`** — Autofocus, focus trapping, focus restoration, focus groups, and roving tabindex (`createAutofocus`, `createFocusTrap`, `createFocusRestore`, `createFocusGroup`, `makeRovingScope`).
- **`gestures`** — Ref-based touch/pointer gesture recognizers (`tap`, `doubleTap`, `longPress`, `pan`, `pinch`, `rotate`, `swipe`).
- **`input-mask`** — Input masking patterns for text inputs (`createInputMask`, `createMaskPattern`).
- **`keyboard`** — Held keys, key sequences, key-hold timing, and keyboard shortcuts (`useKeyDownEvent`, `useKeyDownList`, `useCurrentlyHeldKey`, `useKeyDownSequence`, `createKeyHold`, `createShortcut`).
- **`list-state`** — Keyboard-navigable single- and multi-select list state (`createListState`, `createMultiSelectListState`).
- **`mouse`** — Cursor coordinates and element-relative mouse position (`createMousePosition`, `createPositionToElement`).
- **`pointer`** — Unified pointer listeners, position, and multi-pointer list tracking (`createPointerListeners`, `createPerPointerListeners`, `createPointerPosition`, `createPointerList`).
- **`scroll`** — Element/window scroll position tracking and body scroll lock (`createScrollPosition`, `useWindowScrollPosition`, `useWindowScrollPositionRaf`, `createPreventScroll`).
- **`selection`** — Reactive text selection (`window.getSelection()`) (`createSelection`).

## Network & Realtime

- **`connectivity`** — Reactive `navigator.onLine` signal (`createConnectivitySignal`).
- **`cookies`** — Isomorphic signal-based cookies for client preferences and SSR (`createServerCookie`, `createUserTheme`, `getCookiesString`).
- **`graphql`** — GraphQL client and mutation/query helpers (`createGraphQLClient`, `createGraphQLMutation`).
- **`post-message`** `[unreleased]` — Origin- and channel-checked `window`, `iframe`, and `MessagePort` messaging (`makePostMessage`, `createPostMessage`).
- **`sse`** — Server-Sent Events (`EventSource`) with optional SharedWorker multiplexing (`makeSSE`, `createSSE`, `makeSSEWorker`, `./worker`, `./worker-handler`).
- **`websocket`** — WebSocket and auto-reconnecting WebSocket primitives (`makeWS`, `createWS`, `createWSState`, `createWSMessage`, `makeReconnectingWS`, `createReconnectingWS`).

## Reactivity & Data Structures

- **`async`** — Stream readers, abortable async helpers, retry wrappers, and aggregation (`fromStream`, `fromJSONStream`, `makeAbortable`, `createAbortable`, `makeRetrying`, `createAggregated`).
- **`collections`** — Fine-grained reactive `Map` and `Set` with async/refreshable sources, optimistic updates, and SSR (`createReactiveMap`, `createReactiveSet`).
- **`controlled-signal`** — Controlled/uncontrolled state pattern for headless UI components (`createControllableSignal`, `createControllableBooleanSignal`, `createControllableArraySignal`, `createControllableSetSignal`, `createToggleState`).
- **`deep`** — Deep tracking and store update capture (`trackDeep`, `trackStore`, `captureStoreUpdates`).
- **`destructure`** — Destructure reactive objects/props/stores into individual accessors (`destructure`).
- **`lifecycle`** — Mount/hydration/element-connect lifecycle helpers (`createIsMounted`, `isHydrated`, `onElementConnect`, `createConnectRef`).
- **`map`** — Reactive `Map` and `WeakMap` collections (`ReactiveMap`, `ReactiveWeakMap`).
- **`memo`** — Extended memo primitives: latest, writable, lazy, cached, pure reaction (`createLatest`, `createLatestMany`, `createWritableMemo`, `createLazyMemo`, `createPureReaction`, `createMemoCache`).
- **`mutable`** — Mutable proxy store alternative to `createStore` (`createMutable`, `modifyMutable`).
- **`rootless`** — Manage reactive roots, shared singletons, hydration-safe singletons, and root pools (`createHydratableSingletonRoot`, `createSingletonRoot`, `createSharedRoot`, `createSubRoot`, `createRootPool`, `createCallback`, `createDisposable`).
- **`set`** — Reactive `Set`/`WeakSet` plus reactive set algebra (`ReactiveSet`, `ReactiveWeakSet`, `union`, `intersection`, `difference`, `symmetricDifference`).
- **`signal-builders`** — Chainable reactive array/object/math signal transformations (`push`, `filter`, `sort`, `map`, `get`, `merge`).
- **`sortable`** — Reactive comparators, sorted views, sorted search/insert, and per-item rank tracking (`ascending`, `descending`, `by`, `combine`, `makeSorted`).
- **`state-machine`** — Reactive finite state machine (`createMachine`).
- **`static-store`** — Lightweight fixed-shape reactive object without Proxy overhead (`createStaticStore`, `createDerivedStaticStore`).
- **`trigger`** — Manual reactive invalidation triggers and keyed trigger caches (`createTrigger`, `createTriggerCache`).

## Sensors & Device

- **`orientation`** — Screen Orientation API tracking (`makeOrientation`, `createOrientation`).
- **`sensors`** — Accelerometer, gyroscope, compass, battery, and generic Sensor API (`makeAccelerometer`, `createAccelerometer`, `makeGyroscope`, `createGyroscope`, `makeSensor`, `createSensor`).
- **`vibrate`** — Vibration API patterns and pulses (`isVibrationSupported`, `makeVibrate`, `createVibrate`, `makePulse`, `createPulse`).

## UI Patterns & Headless Components

- **`dismissable`** `[unreleased]` — Stacked dismissable layers with Escape, outside press, and outside focus handling (`makeDismissableLayer`, `createDismissableLayer`, `useLayerStack`, `isTopLayer`).
- **`drag-drop`** — Composable pointer and native HTML drag-and-drop primitives (`makeDraggable`, `makeDroppable`, `makeNativeDroppable`, `createDraggable`, `createDroppable`, `createNativeDroppable`).
- **`floating`** `[unreleased]` — Floating UI positioning (`placement`, `offset`, `flip`, `shift`, `size`, `arrow`) with auto-update (`computePosition`, `makeAutoUpdate`, `createFloating`).
- **`form`** — Per-field reactive form state, sync/async validation, and DOM binding (`createForm`, `toFormData`, `createFormResetListener`).
- **`marker`** — Highlight matching substrings reactively (`createMarker`).
- **`masonry`** — Reactive masonry grid layout (`createMasonry`).
- **`pagination`** — Pagination controls, page segments, and infinite scroll (`createPagination`, `createSegment`, `createInfiniteScroll`).
- **`virtual`** — Virtualized list primitive and component for large datasets (`createVirutalList`, `VirtualList`).

## Utilities

- **`analytics`** — Plugin-compatible queued analytics pipeline with SolidStart/TanStack relays (`makeAnalytics`, `createAnalytics`, `AnalyticsProvider`, `useAnalytics`, `./relay`, `./relay/solidstart`, `./relay/tanstack`).
- **`commerce`** `[unreleased]` — Engine-agnostic storefront primitives for cart, variants, catalog, money, markets, customer, and wishlist with Shopify & Medusa adapters (`createCommerce`, `CommerceProvider`, `createCart`, `createProduct`, `createVariantSelection`, `createCatalog`, `createMarket`, `createCustomer`, `createWishlist`, `makeCommerceHandler`, `makeRemoteAdapter`, `./shopify`, `./medusa`, `./testing`).
- **`controlled-props`** — Controlled component prop helpers (`createControlledProp`).
- **`cursor`** — Reactive CSS cursor management for body, elements, or drag states (`makeBodyCursor`, `createBodyCursor`, `createElementCursor`, `createDragCursor`).
- **`date`** — Reactive dates, relative time ("time ago"), differences, and countdowns (`createDate`, `createDateNow`, `createTimeDifference`, `createTimeAgo`, `createCountdown`).
- **`event-bus`** — Pub/sub emitters, hubs, and event stacks (`createEventBus`, `createEmitter`, `createEventHub`, `createEventStack`).
- **`event-dispatcher`** — Typed component event dispatcher (`createEventDispatcher`).
- **`flux-store`** — Global flux-style store factory with actions (`createFluxStore`, `createFluxStoreFactory`, `createActions`).
- **`history`** — Undo/redo history stack over reactive sources (`createUndoHistory`).
- **`i18n`** — Lightweight dictionary flattening, template interpolation, and rich text translation (`flatten`, `translator`, `resolveTemplate`, `resolveRichTemplate`).
- **`platform`** — Static boolean flags for browser/OS/device detection.
- **`promise`** — Await reactive conditions (`until`, `untilAll`, `untilAny`), timeouts, and retries (`promiseTimeout`, `raceTimeout`, `retry`).
- **`props`** — Merge, filter, and partition JSX props and event handlers (`combineProps`, `combineHandlers`, `filterProps`, `partitionProps`).
- **`queue`** — FIFO, priority, and concurrent async task queues (`makeQueue`, `createQueue`, `createPriorityQueue`, `createTaskQueue`, `createConcurrentTaskQueue`).
- **`scheduled`** — Debounced/throttled callbacks and reactive derived accessors (`debounce`, `throttle`, `scheduleIdle`, `leading`, `createDebounced`, `createThrottled`).
- **`script-loader`** — Dynamically load external `<script>` tags (`createScriptLoader`).
- **`share`** — Web Share API and social share links (`makeWebShare`, `createWebShare`, `createSocialShare`).
- **`utils`** — Core authoring utilities: `access`, `asArray`, `accessArray`, `tryOnCleanup`, `chain`, `noop`, `isServer`, `globalRegistry`, `MaybeAccessor`, plus `./immutable` and `./colors`.

## Unmigrated / Internal (Do Not Use in Solid 2.0 Apps)

- **`fetch`** `[solid-1]` — Still peers on Solid 1.x; use async memos or router `query`.
- **`resource`** `[solid-1]` — Still peers on Solid 1.x; use async memos or `@solid-primitives/async`.
- **`match`** — Internal template example (`MatchTag`, `MatchValue`).
