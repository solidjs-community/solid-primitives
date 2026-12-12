import { onCleanup } from "solid-js";
import { isServer } from "@solidjs/web";
import type { Accessor } from "solid-js";
import { createHydratableSignal } from "@solid-primitives/utils";

/**
 * Returns a reactive accessor that reflects the user's `prefers-reduced-motion` system
 * preference. Automatically updates when the OS setting changes.
 *
 * Returns `false` on the server (SSR-safe). During hydration it also starts as `false`, to match
 * the server-rendered markup, and reads the preference in the animation frame after hydration.
 *
 * @returns `Accessor<boolean>` — `true` if the user has enabled "Reduce Motion".
 *
 * @example
 * ```tsx
 * const prefersReduced = createReducedMotion();
 *
 * return (
 *   <div class={prefersReduced() ? "" : "animate-fade-in"}>
 *     Content
 *   </div>
 * );
 * ```
 *
 * @example
 * ```ts
 * // Gate CSS transitions inline
 * const style = () => ({
 *   transition: prefersReduced() ? "none" : "transform 0.3s ease",
 * });
 * ```
 */
export function createReducedMotion(): Accessor<boolean> {
  if (isServer) return () => false;

  let mq: MediaQueryList | undefined;
  const onChange = (e: MediaQueryListEvent) => setPrefersReduced(e.matches);
  const start = () => {
    mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", onChange);
    return mq.matches;
  };
  // While hydrating, keep the server value: Solid doesn't write to the DOM during hydration, so a
  // different initial value would leave the server's markup in place until the setting changes.
  const [prefersReduced, setPrefersReduced] = createHydratableSignal(false, start);
  onCleanup(() => mq?.removeEventListener("change", onChange));

  return prefersReduced;
}
