/*
 * Ported from solid-focus-trap by Jasmin Noetzli (GiyoMoon)
 * MIT License — https://github.com/corvudev/corvu/tree/main/packages/solid-focus-trap
 * Adapted for Solid.js 2.0 and @solid-primitives/focus by the Solid Primitives Working Group.
 */

import { access, afterPaint, INTERNAL_OPTIONS, type MaybeAccessor } from "@solid-primitives/utils";
import { createEffect, createMemo, createSignal } from "solid-js";
import { scheduleFocusRestore } from "./restoreFocus.ts";

const FOCUSABLE_SELECTOR =
  'a[href]:not([tabindex="-1"]), button:not([tabindex="-1"]), input:not([tabindex="-1"]), textarea:not([tabindex="-1"]), select:not([tabindex="-1"]), details:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

const EVENT_INITIAL_FOCUS = "focusTrap.initialFocus";
const EVENT_FINAL_FOCUS = "focusTrap.finalFocus";
const EVENT_OPTIONS = { bubbles: false, cancelable: true } as const;

const getActiveElement = (container: HTMLElement): Element | null => {
  const root = container.getRootNode();
  return "activeElement" in root
    ? (root as Document | ShadowRoot).activeElement
    : container.ownerDocument.activeElement;
};

export type CreateFocusTrapProps = {
  /** Element to trap focus within. */
  element: MaybeAccessor<HTMLElement | undefined>;
  /** Whether the focus trap is active. Default: `true` */
  enabled?: MaybeAccessor<boolean>;
  /**
   * Watch for DOM mutations inside the container and reload the list of
   * focusable elements accordingly. Without it, an element that is enabled or
   * shown later does not join the list. Default: `true`
   */
  observeChanges?: MaybeAccessor<boolean>;
  /**
   * Element to focus when the trap activates. Skipped if focus is already on an element inside
   * the trap when initial focus is applied (a couple of animation frames after activation).
   * Default: the first focusable element inside `element`.
   */
  initialFocusElement?: MaybeAccessor<HTMLElement | undefined>;
  /**
   * Restore focus to the element that was focused before the trap activated
   * when the trap is deactivated. Default: `true`
   */
  restoreFocus?: MaybeAccessor<boolean>;
  /**
   * Element to focus when the trap deactivates.
   * Default: the element that was focused before the trap activated.
   */
  finalFocusElement?: MaybeAccessor<HTMLElement | undefined>;
  /**
   * Callback fired before the trap moves focus in: on activation (not called if focus is already
   * inside the trap) and when a DOM change inside the trap leaves nothing focused.
   * Call `event.preventDefault()` to suppress the focus move.
   */
  onInitialFocus?: (event: Event) => void;
  /**
   * Callback fired when focus is restored after deactivation.
   * Call `event.preventDefault()` to suppress the focus move.
   */
  onFinalFocus?: (event: Event) => void;
};

/**
 * Traps focus inside the given element. Aware of DOM changes inside the trap
 * via a MutationObserver. Properly restores focus when deactivated.
 *
 * Ported from [solid-focus-trap](https://github.com/corvudev/corvu/tree/main/packages/solid-focus-trap)
 * by Jasmin Noetzli (GiyoMoon), adapted for Solid.js 2.0.
 *
 * @example
 * ```tsx
 * const [ref, setRef] = createSignal<HTMLElement | null>(null);
 * createFocusTrap({ element: ref, enabled: () => isOpen() });
 * <div ref={setRef}>...</div>
 * ```
 */
export const createFocusTrap = (props: CreateFocusTrapProps): void => {
  const [focusableElements, setFocusableElements] = createSignal<HTMLElement[] | undefined>(
    undefined,
    INTERNAL_OPTIONS,
  );

  const firstFocusElement = createMemo(() => {
    const els = focusableElements();
    return els ? (els[0] ?? null) : null;
  });

  const lastFocusElement = createMemo(() => {
    const els = focusableElements();
    return els ? (els[els.length - 1] ?? null) : null;
  });

  let originalFocusedElement: HTMLElement | null = null;

  const loadFocusableElements = (container: HTMLElement) => {
    // Only state set inside the container counts: changes further out are not observed, and a modal
    // dialog stays usable inside an inert ancestor.
    const isInside = (element: Element | null) =>
      element !== null && element !== container && container.contains(element);
    const sorted = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      // Disabled and hidden elements are no Tab stops: as the first or last element they would
      // carry the wrap handlers where Tab never arrives, and Tab would leave the trap.
      .filter(
        element =>
          !isInside(element.closest("[hidden], [inert]")) &&
          !(element.matches(":disabled") && isInside(element.closest("[disabled]"))) &&
          !element.matches('input[type="hidden"]'),
      )
      .map((element, domIndex) => ({ element, domIndex, tabIndex: element.tabIndex }))
      .sort((a, b) =>
        a.tabIndex === b.tabIndex ? a.domIndex - b.domIndex : a.tabIndex - b.tabIndex,
      )
      .map(({ element }) => element);
    setFocusableElements(sorted);
    return sorted;
  };

  const focusInitially = (container: HTMLElement, first: HTMLElement | null | undefined) => {
    const target = access(props.initialFocusElement ?? null) ?? first ?? container;
    const { onInitialFocus } = props;
    if (onInitialFocus) {
      const event = new CustomEvent(EVENT_INITIAL_FOCUS, EVENT_OPTIONS);
      container.addEventListener(EVENT_INITIAL_FOCUS, onInitialFocus);
      container.dispatchEvent(event);
      container.removeEventListener(EVENT_INITIAL_FOCUS, onInitialFocus);
      if (event.defaultPrevented) return;
    }
    target.focus();
  };

  const triggerRestoreFocus = (container: HTMLElement, fallbackTarget: HTMLElement | null) => {
    scheduleFocusRestore({
      resolveEventTarget: () => container,
      eventName: EVENT_FINAL_FOCUS,
      shouldRestore: () => access(props.restoreFocus ?? true),
      resolveTarget: () => access(props.finalFocusElement) ?? null,
      fallbackTarget,
      onFinalFocus: props.onFinalFocus,
    });
  };

  const onFirstElementKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Tab" && event.shiftKey) {
      event.preventDefault();
      lastFocusElement()!.focus();
    }
  };

  const onLastElementKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Tab" && !event.shiftKey) {
      event.preventDefault();
      firstFocusElement()!.focus();
    }
  };

  const preventTab = (event: KeyboardEvent) => {
    if (event.key === "Tab") event.preventDefault();
  };

  // Activate / deactivate the trap when element or enabled changes.
  createEffect(
    () => ({
      container: access(props.element),
      enabled: access(props.enabled ?? true),
      observeChanges: access(props.observeChanges ?? true),
    }),
    ({ container, enabled, observeChanges }) => {
      if (!container || !enabled) return;

      let active = true;
      originalFocusedElement = document.activeElement as HTMLElement | null;
      loadFocusableElements(container);

      afterPaint(() => {
        if (!active) return;
        const activeElement = getActiveElement(container);
        if (
          activeElement &&
          activeElement !== container &&
          activeElement !== container.ownerDocument.body &&
          container.contains(activeElement)
        ) {
          return;
        }
        focusInitially(container, firstFocusElement());
      });

      const observer = new MutationObserver(records => {
        // Of the `type` changes, only those to or from "hidden" affect the list. Others, such as a
        // show-password toggle, must not move focus.
        if (
          records.every(
            ({ attributeName, oldValue, target }) =>
              attributeName === "type" &&
              oldValue?.toLowerCase() !== "hidden" &&
              !(target as Element).matches('input[type="hidden"]'),
          )
        )
          return;

        afterPaint(() => {
          if (!active) return;
          const elements = loadFocusableElements(container);
          const activeElement = container.ownerDocument.activeElement;
          if (!activeElement || activeElement === container.ownerDocument.body) {
            // The signal update is staged, so use the just-scanned elements here.
            focusInitially(container, elements[0]);
          }
        });
      });

      if (observeChanges) {
        observer.observe(container, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ["tabindex", "disabled", "hidden", "inert", "type"],
          attributeOldValue: true,
        });
      }

      return () => {
        active = false;
        if (observeChanges) observer.disconnect();
        setFocusableElements(undefined);
        // Snapshot now, synchronously — the restore is scheduled via afterPaint (deferred by a
        // couple of animation frames), and a later activation before it fires would otherwise
        // overwrite originalFocusedElement out from under the still-pending restore.
        triggerRestoreFocus(container, originalFocusedElement);
      };
    },
  );

  // When there are no focusable elements, block all Tab key presses.
  createEffect(
    () => focusableElements(),
    elements => {
      if (!elements || elements.length !== 0) return;
      document.addEventListener("keydown", preventTab);
      return () => document.removeEventListener("keydown", preventTab);
    },
  );

  // Shift+Tab on the first element → wrap to last.
  createEffect(
    () => firstFocusElement(),
    el => {
      if (!el) return;
      el.addEventListener("keydown", onFirstElementKeyDown);
      return () => el.removeEventListener("keydown", onFirstElementKeyDown);
    },
  );

  // Tab on the last element → wrap to first.
  createEffect(
    () => lastFocusElement(),
    el => {
      if (!el) return;
      el.addEventListener("keydown", onLastElementKeyDown);
      return () => el.removeEventListener("keydown", onLastElementKeyDown);
    },
  );
};
