/*

MIT License (MIT)
Inspired by & directly forked from use-presence by Jan Amann @amannn
See https://github.com/amannn/react-hooks/tree/main/packages/use-presence

*/

import {
  createSignal,
  createEffect,
  type Accessor,
  createMemo,
  untrack,
  onFlush,
  isPending,
} from "solid-js";
import { type MaybeAccessor, asAccessor, INTERNAL_OPTIONS } from "@solid-primitives/utils";

export type SharedTransitionConfig = {
  /** Duration in milliseconds used both for enter and exit transitions. */
  transitionDuration: MaybeAccessor<number>;
};

export type SeparateTransitionConfig = {
  /** Duration in milliseconds used for enter transitions (overrides `transitionDuration` if provided). */
  enterDuration: MaybeAccessor<number>;
  /** Duration in milliseconds used for exit transitions (overrides `transitionDuration` if provided). */
  exitDuration: MaybeAccessor<number>;
};

export type Options = (
  | SharedTransitionConfig
  | SeparateTransitionConfig
  | (SharedTransitionConfig & SeparateTransitionConfig)
) & {
  /** Opt-in to animating the entering of an element if `isVisible` is `true` during the initial mount. */
  initialEnter?: boolean;
  /**
   * Opt-in to animation-aware transitions. When `true`, instead of waiting for the duration, the
   * transition is over once every finite animation of the element and its descendants
   * (`element.getAnimations({ subtree: true })`: CSS transitions, CSS animations and Web Animations)
   * has finished or been cancelled (paused ones are not waited for, and the wait is capped at the
   * greater of 10x the duration and 10s). The duration is otherwise ignored, and only used when the
   * animations cannot be observed: no element is known (see `element` / `ref`) or the environment
   * lacks `getAnimations` (e.g. jsdom). Defaults to `false` (timer only).
   */
  animations?: boolean;
  /**
   * The element to observe when `animations` is enabled, as an alternative to passing
   * {@link PresenceResult.ref} as the element's `ref`. Read when a transition starts.
   */
  element?: Accessor<Element | null | undefined>;
};

type AnimationHost = Element & { getAnimations: (options?: { subtree?: boolean }) => Animation[] };

const canObserveAnimations = (el: Element | null | undefined): el is AnimationHost =>
  !!el && el.isConnected && typeof (el as Partial<AnimationHost>).getAnimations === "function";

const pendingAnimations = (el: AnimationHost) =>
  el.getAnimations({ subtree: true }).filter(
    a =>
      a.effect?.getComputedTiming().endTime !== Infinity &&
      // a paused animation (or one with playbackRate 0) never finishes, so it cannot be waited for
      a.playState !== "paused" &&
      a.playbackRate !== 0,
  );

/** Upper bound for waiting on animations: generous relative to the duration, never below 10s. */
const animationWaitLimit = (duration: number) => Math.max(10 * duration, 10_000);

/**
 * Resolves once the animations of `el` (and its descendants) have settled. Animations started
 * while waiting (e.g. a transition that begins after the first one ended) are awaited too.
 */
async function settleAnimations(
  el: AnimationHost,
  isCancelled: () => boolean,
  duration: number,
): Promise<void> {
  // Hard wall-clock bound for the whole wait, so an animation that never settles (e.g. paused
  // mid-wait) or an element that keeps starting animations cannot keep itself mounted forever.
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>(resolve => {
    timeoutId = setTimeout(resolve, animationWaitLimit(duration));
  });
  let expired = false;
  void deadline.then(() => (expired = true));
  try {
    for (let round = 0; round < 10 && !expired && !isCancelled(); round++) {
      const running = pendingAnimations(el);
      if (!running.length) return;
      await Promise.race([Promise.allSettled(running.map(a => a.finished)), deadline]);
    }
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Animates the appearance of its children.
 *
 * @internal - to be combined with `createPresence` in the future
 */
function createPresenceBase(
  /** Indicates whether the component that the resulting values will be used upon should be visible to the user. */
  source: Accessor<boolean>,
  options: Options,
  /** Called when an exit completes. */
  onExited?: VoidFunction,
) {
  const exitDuration = asAccessor(
    "exitDuration" in options ? options.exitDuration : options.transitionDuration,
  );
  const enterDuration = asAccessor(
    "enterDuration" in options ? options.enterDuration : options.transitionDuration,
  );

  // Not a signal: it is only read when a transition starts, never reactively.
  let refElement: Element | null | undefined;
  const ref = (el: Element | null) => {
    refElement = el;
  };
  /** The element to observe for this transition, if animations can be observed at all. */
  const observableElement = (): AnimationHost | undefined => {
    if (!options.animations) return;
    const el = (options.element && untrack(options.element)) || refElement;
    return canObserveAnimations(el) ? el : undefined;
  };

  const initialSource = untrack(source);
  const initialState = options.initialEnter ? false : initialSource;

  // Everything below is derived from `source`, except the time-driven facts ("a timed exit finished",
  // "the next frame arrived", "the enter timer fired"). Those can only be learned from a timer or
  // an animation frame, so they are written from those callbacks and nowhere else.
  //
  // `transition` counts the changes of `source`, and each time-driven fact records the generation
  // it was reached in. Any later change of `source` therefore invalidates it without anything
  // having to reset it, so no effect has to copy `source` into other signals (which Solid 2
  // reports as EFFECT_RELAY_TEAR: the first frame would show the new `source` with stale state).
  const transition = createMemo<{ generation: number; timerExitDuration: number | undefined }>(
    previous => {
      const shouldMount = source();
      const generation = (previous?.generation ?? -1) + 1;
      // Sample timer-only (and unobservable-animation fallback) exits at the source change so later duration updates cannot affect them.
      const timerExitDuration =
        shouldMount || generation === 0
          ? undefined
          : untrack(() => (observableElement() ? undefined : exitDuration()));
      return { generation, timerExitDuration };
    },
  );
  const generation = () => transition().generation;
  // Written from timer / animation frame callbacks only, which run outside any owner, so these
  // deliberately do not opt in to `ownedWrite`: a write from an owned scope should still be flagged.
  const [exitedIn, setExitedIn] = createSignal<number>(0);
  const [visibleIn, setVisibleIn] = createSignal<number>(initialState ? 0 : -1);
  const [enteredIn, setEnteredIn] = createSignal<number>(initialState ? 0 : -1);

  const isImmediateExit = (duration: number | undefined) => duration !== undefined && duration <= 0;
  const isMounted = createMemo(() => {
    if (source()) return true;
    const { generation, timerExitDuration } = transition();
    return !isImmediateExit(timerExitDuration) && exitedIn() !== generation;
  });
  const isVisible = createMemo(() => source() && visibleIn() === generation());
  const hasEntered = createMemo(() => source() && enteredIn() === generation());

  const isExiting = createMemo(() => isMounted() && !source());
  const isEntering = createMemo(() => source() && !hasEntered());
  const isAnimating = createMemo(() => isEntering() || isExiting());

  // A timer and done() can both complete before the signal write commits.
  let finishedExitIn = 0;
  const finishExit = (generation: number) => {
    if (finishedExitIn === generation) return;
    finishedExitIn = generation;
    setExitedIn(generation);
    onExited?.();
  };

  // Exit: unmount once the exit duration is over, unless `source` came back in the meantime.
  createEffect(
    () => (source() ? undefined : transition()),
    exit => {
      if (!exit || exit.generation === 0) return;
      const { generation, timerExitDuration } = exit;
      if (isImmediateExit(timerExitDuration)) {
        // The derived state has already unmounted. Notify without writing a signal in the effect.
        onExited?.();
        return;
      }
      const el = observableElement();
      const duration = timerExitDuration ?? untrack(exitDuration);
      if (el) {
        // Cleanup runs when `source` comes back (or on dispose), which cancels the wait.
        let cancelled = false;
        settleAnimations(el, () => cancelled, duration).then(
          () => !cancelled && finishExit(generation),
        );
        return () => {
          cancelled = true;
        };
      }
      const timeoutId = setTimeout(() => finishExit(generation), duration);
      return () => clearTimeout(timeoutId);
    },
  );

  // Enter, step 1: become visible on the frame after mounting.
  createEffect(
    () => source() && !isVisible(),
    shouldAnimate => {
      if (!shouldAnimate) return;
      // Force reflow so the initial invisible state is painted before
      // isVisible becomes true, enabling CSS transitions to fire.
      document.body.offsetHeight;
      const enteringIn = untrack(generation);
      const animationFrameId = requestAnimationFrame(() => setVisibleIn(enteringIn));
      return () => cancelAnimationFrame(animationFrameId);
    },
  );

  // Enter, step 2: the enter transition is over once enter duration has passed since becoming visible.
  createEffect(
    () => isVisible() && !hasEntered(),
    shouldTrackEnter => {
      if (!shouldTrackEnter) return;
      const enteringIn = untrack(generation);
      const el = observableElement();
      if (el) {
        let cancelled = false;
        settleAnimations(el, () => cancelled, enterDuration()).then(
          () => !cancelled && setEnteredIn(enteringIn),
        );
        return () => {
          cancelled = true;
        };
      }
      const timeoutId = setTimeout(() => setEnteredIn(enteringIn), enterDuration());
      return () => clearTimeout(timeoutId);
    },
  );

  /**
   * Ends the transition that is running when it is called (as of the last flush) now instead of
   * waiting for its duration, which then only acts as a fallback. Like the timers above, it writes
   * only the time-driven facts, stamped with the current generation. It does not know which
   * transition the caller meant: a late call ends whatever transition is running by then, so
   * callbacks that may outlive their transition use {@link bindDone}. Meant for the element's own
   * `transitionend` / `animationend` handlers, which run outside any owner.
   * @param event when given, events bubbling up from descendants are ignored
   */
  const done = (event?: Event) => {
    // Ignore events bubbling up from descendants: their transitions are not the element's own.
    if (event && event.currentTarget && event.target !== event.currentTarget) return;
    const current = untrack(generation);
    if (untrack(source)) {
      if (untrack(hasEntered)) return;
      setVisibleIn(current);
      setEnteredIn(current);
    } else if (untrack(isMounted)) {
      finishExit(current);
    }
  };

  /**
   * Returns a `done` bound to the transition running now (as of the last flush): once `source`
   * has changed again, calling it does nothing, so a late callback of an obsolete animation cannot
   * end a newer transition. Stamped with the generation like the timers above, nothing is written.
   */
  const bindDone = (): ((event?: Event) => void) => {
    const boundTo = untrack(generation);
    return event => {
      if (untrack(generation) === boundTo) done(event);
    };
  };

  /**
   * Attributes for styling hooks, to spread onto the element: `data-starting-style` while it
   * should render its initial (pre-enter) style, `data-ending-style` while it is exiting.
   */
  const attrs = createMemo(() => {
    const starting = source() && !isVisible();
    return {
      "data-starting-style": starting ? ("" as const) : undefined,
      "data-ending-style": isExiting() ? ("" as const) : undefined,
    };
  });

  return {
    isMounted,
    isVisible,
    isAnimating,
    ref,
    attrs,
    isEntering,
    isExiting,
    done,
    bindDone,
  };
}

const itemShouldBeMounted = <TItem>(item: TItem) => item !== false && item != null;

/**
 * The result of {@link createPresence}.
 */
export type PresenceResult<TItem> = {
  /** Should the component be returned from render? */
  isMounted: Accessor<boolean>;
  /** The item that is currently mounted. */
  mountedItem: Accessor<TItem | undefined>;
  /** Should the component have its visible styles applied? */
  isVisible: Accessor<boolean>;
  /** Is the component either entering or exiting currently? */
  isAnimating: Accessor<boolean>;
  /** Is the component entering currently? */
  isEntering: Accessor<boolean>;
  /** Is the component exiting currently? */
  isExiting: Accessor<boolean>;
  /**
   * A `ref` for the animated element, used when `animations` is enabled to observe its animations.
   * Not needed when the `element` option is given.
   */
  ref: (el: Element | null) => void;
  /**
   * Attributes to spread onto the element (`{...presence.attrs()}`): `data-starting-style` before
   * the element becomes visible, `data-ending-style` while it exits. Target them from CSS, e.g.
   * `.panel[data-starting-style] { opacity: 0 }`.
   */
  attrs: Accessor<{ "data-starting-style": "" | undefined; "data-ending-style": "" | undefined }>;
  /**
   * Ends the current enter or exit transition right away instead of waiting for its duration, which
   * then only acts as a fallback timeout. Pass it as an `onTransitionEnd` / `onAnimationEnd` handler,
   * or call it yourself. Events bubbling up from descendants are ignored. Does nothing while no
   * transition is running.
   *
   * It ends whichever transition is running when it is called: a late call (e.g. from a JS
   * animation that was started for an earlier transition) ends the newer one. For callbacks that
   * can outlive their transition, use {@link PresenceResult.bindDone}.
   */
  done: (event?: Event) => void;
  /**
   * Returns a `done` bound to the transition that is running now. Once the item has changed again,
   * calling it does nothing, so a late completion callback of an obsolete animation cannot end the
   * newer transition. Call it once the transition has started (e.g. where you start the animation,
   * from an effect on `isEntering()` / `isExiting()`): it binds to the state as of the last flush, so
   * a call made right after changing the item, before that change is flushed, binds to the previous
   * transition and its callback is then ignored (the duration still ends the transition).
   */
  bindDone: () => (event?: Event) => void;
};

/**
 * Utility to animate the presence of an element based on the existence of data or lack thereof.
 * Timer-only exits with a nonpositive duration (including `animations: true` when animations
 * cannot be observed) unmount in the same reactive flush.
 *
 * @param item a reactive value driving the transition
 * @param options options to configure the transition, see {@link Options}
 * @returns an object with reactive accessors representing the state of the transition. See {@link PresenceResult}.
 *
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/presence#createPresence
 *
 * @example
 * ```ts
 * const items = ["foo", "bar", "baz", "qux"];
 * const [activeItem, setActiveItem] = createSignal(items[0]);
 * const presence = createPresence(activeItem);
 * ```
 */
export function createPresence<TItem>(
  item: Accessor<TItem | undefined>,
  options: Options,
): PresenceResult<TItem> {
  const initial = untrack(item);
  // The item lives in a box: a signal cannot hold a function directly (`createSignal(fn)` derives
  // from it, and a setter calls it as an updater), and an item can well be one (a component).
  const [mounted, setMounted] = createSignal<{ item: TItem | undefined }>(
    { item: initial },
    INTERNAL_OPTIONS,
  );
  const mountedItem: Accessor<TItem | undefined> = () => mounted().item;
  const setMountedItem = (item: TItem | undefined) => setMounted({ item });
  const [shouldBeMounted, setShouldBeMounted] = createSignal<boolean>(
    itemShouldBeMounted(initial),
    INTERNAL_OPTIONS,
  );
  // Keeps `mountedItem` / `shouldBeMounted` in step with `item`. It runs when `item` changes and
  // when an exit transition has finished (see `onExited`), and nowhere else: a change while still
  // mounted only starts the exit, the swap itself happens once the exit is over.
  //
  // It must not be an effect that also tracks `isMounted`: `isMounted` is derived from
  // `shouldBeMounted`, which is written here, so the effect would feed back into its own inputs
  // (Solid 2: EFFECT_WRITES_OWN_SOURCE / EFFECT_RELAY_TEAR). `isM` is passed in rather than tracked.
  const syncItem = (currentItem: TItem | undefined, isM: boolean) => {
    const mounted = untrack(mountedItem);
    if (mounted !== currentItem) {
      if (isM) {
        setShouldBeMounted(false);
      } else if (itemShouldBeMounted(currentItem)) {
        setMountedItem(currentItem);
        setShouldBeMounted(true);
      }
    } else {
      setShouldBeMounted(itemShouldBeMounted(currentItem));
    }
  };

  const { isMounted, ...rest } = createPresenceBase(shouldBeMounted, options, () =>
    // Runs after the flush in which `isMounted` turned false, so consumers get to see the gap between
    // two items (a `<Show when={isMounted()}>` unmounts the old subtree and mounts a fresh one), and
    // `item` is read as committed rather than as it was before a write that has not been flushed yet.
    onFlush(() => {
      // An item that is pending or errored is left to the effect below, which swaps once it settles.
      if (isPending(item)) return;
      let currentItem: TItem | undefined;
      try {
        currentItem = untrack(item);
      } catch {
        return;
      }
      syncItem(currentItem, untrack(isMounted));
    }),
  );

  createEffect(
    () => item(),
    currentItem => syncItem(currentItem, untrack(isMounted)),
  );

  return {
    ...rest,
    isMounted: () => isMounted() && mountedItem() !== undefined,
    mountedItem,
  };
}
