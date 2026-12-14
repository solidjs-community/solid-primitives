import { type Accessor, createEffect, onCleanup, untrack } from "solid-js";
import { isServer } from "@solidjs/web";
import { access, type MaybeAccessor, noop } from "@solid-primitives/utils";
import {
  bindFaviconLink,
  resolveFaviconHref,
  type FaviconController,
  type FaviconOptions,
} from "./link.ts";
import { createHydratedValue } from "./hydration.ts";

/**
 * Sets the document's favicon to `href`, restoring whatever href (or absence of a link element)
 * was there before once `dispose()` is called.
 *
 * Non-reactive: `href` is a plain string. For a reactive, auto-disposing version see
 * {@link createFavicon}.
 *
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/favicon#makeFavicon
 * @example
 * const favicon = makeFavicon("/favicon-dark.svg");
 * favicon.setHref("/favicon-light.svg");
 * favicon.dispose(); // restores the previous favicon
 */
export function makeFavicon(href: string, options: FaviconOptions = {}): FaviconController {
  if (isServer) {
    return { href, setHref: noop, dispose: noop };
  }
  return bindFaviconLink(options.rel ?? "icon", href);
}

/**
 * Reactively sets the document's favicon to `href`. Restores the previous favicon on cleanup.
 *
 * @param href a url/path, or an accessor returning one, to apply as the favicon
 * @returns an accessor of the currently-applied favicon href
 *
 * @see https://github.com/solidjs-community/solid-primitives/tree/main/packages/favicon#createFavicon
 * @example
 * const href = createFavicon(() => (unreadCount() > 0 ? "/favicon-alert.svg" : "/favicon.svg"));
 */
export function createFavicon(
  href: MaybeAccessor<string>,
  options: FaviconOptions = {},
): Accessor<string> {
  if (isServer) {
    return () => access(href);
  }

  // `untrack` — this initial read must not happen as a top-level tracked read (it isn't inside
  // JSX, a memo, or an effect's compute phase), or Solid's dev-mode diagnostics flag it as
  // `STRICT_READ_UNTRACKED`.
  const favicon = makeFavicon(
    untrack(() => access(href)),
    options,
  );
  // Derived from `href`, not mirrored out of the <link> after the effect writes it: a consumer
  // reading this together with whatever changed `href` sees both in the same flush, and JSX/effects
  // that read it track `href`. A plain getter, not a memo: it's cheap, and a memo here (client-only)
  // would take a hydration id the server never took (#1181). While hydrating it reads the raw
  // `href` the server rendered: the server has no `document.baseURI` to resolve it against.
  const current = createHydratedValue(
    () => access(href),
    () => resolveFaviconHref(access(href)),
  );

  if (typeof href === "function") {
    // `defer: true` — the initial value was already applied synchronously above via `makeFavicon`.
    // `transparent` — client-only (the server returns above), so it must take no hydration id.
    createEffect(
      () => href(),
      value => {
        favicon.setHref(value);
      },
      { defer: true, transparent: true },
    );
  }

  onCleanup(favicon.dispose);

  return current;
}
