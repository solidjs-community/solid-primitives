import {
  access,
  afterHydration,
  createServerSafeSignal,
  noop,
  wrapSetter,
  type MaybeAccessor,
} from "@solid-primitives/utils";
import {
  type Accessor,
  type Setter,
  createMemo,
  createSignal,
  getOwner,
  isDisposed,
  mapArray,
  flush,
  onCleanup,
  untrack,
  isHydrating,
} from "solid-js";
import { isServer, type JSX } from "@solidjs/web";

/**
 * createSegment - create a reactive segment out of an array of items
 * @param {MaybeAccessor<any[]>} items - array of items
 * @param {MaybeAccessor<number>} limit - limit of items per segment
 * @param {Accessor<number>} page - segment number starting with 1
 *
 * ```ts
 * const [limit, setLimit] = createSignal(10);
 * const [paginationProps, page, setPage] = createPagination(() => ({
 *   pages: Math.ceil(items().length / limit())
 * }));
 * const segment = createSegment(items, limit, page);
 * ```
 */
export const createSegment = <T>(
  items: MaybeAccessor<T[]>,
  limit: MaybeAccessor<number>,
  page: Accessor<number>,
): Accessor<T[]> => {
  return createMemo(prev => {
    const currentItems = access(items);
    const start = (page() - 1) * access(limit);
    const end = Math.min(start + access(limit), currentItems.length);
    // keep the previous segment only if it still holds the same items
    if (prev && prev.length === Math.max(0, end - start)) {
      // indexed loop, not every(): every() skips holes in sparse arrays
      let same = true;
      for (let index = 0; index < prev.length; index++) {
        if (prev[index] !== currentItems[start + index]) {
          same = false;
          break;
        }
      }
      if (same) return prev;
    }
    return currentItems.slice(start, end);
  });
};

export type PaginationOptions = {
  /** the overall number of pages */
  pages: number;
  /** the highest number of pages to show at the same time */
  maxPages?: number;
  /** start with another page than `1` */
  initialPage?: number;
  /** number of pages a large jump, if it should exist, should skip */
  jumpPages?: number;
  /** show an element for the previous page */
  showPrev?: boolean | ((page: number, pages: number) => boolean);
  /** show an element for the next page */
  showNext?: boolean | ((page: number, pages: number) => boolean);
  /** content for the previous page element, e.g. an SVG icon, default is "<" */
  prevContent?: JSX.Element;
  /** content for the next page element, e.g. an SVG icon, default is ">" */
  nextContent?: JSX.Element;
  /** accessible name for the previous page element, default is "Previous page" */
  prevAriaLabel?: string;
  /** accessible name for the next page element, default is "Next page" */
  nextAriaLabel?: string;
  /** show an element for the first page */
  showFirst?: boolean | ((page: number, pages: number) => boolean);
  /** show an element for the last page */
  showLast?: boolean | ((page: number, pages: number) => boolean);
  /** content for the first page element, e.g. an SVG icon, default is "|<" */
  firstContent?: JSX.Element;
  /** content for the last page element, e.g. an SVG icon, default is ">|" */
  lastContent?: JSX.Element;
  /** accessible name for the first page element, default is "First page" */
  firstAriaLabel?: string;
  /** accessible name for the last page element, default is "Last page" */
  lastAriaLabel?: string;
  /** always show first and last page, with an adjacent ellipsis if there is a gap */
  showEllipsis?: boolean | ((page: number, pages: number) => boolean);
  /** content for the ellipsis element, e.g. an SVG icon or a text */
  ellipsisContent?: () => JSX.Element;
  /**
   * with `maxPages` below 5, there is no room for the first and last page, both ellipses and the
   * current page; set this to show no ellipsis then, as if `showEllipsis` was false
   */
  hideEllipsisWithoutRoom?: boolean;
};

export type PaginationProps = {
  "aria-current"?: "page";
  "aria-label"?: string;
  disabled?: boolean;
  /** hides ellipsis from screen readers to be accessible */
  inert?: boolean;
  onClick?: JSX.EventHandlerUnion<HTMLButtonElement, MouseEvent>;
  onKeyUp?: JSX.EventHandlerUnion<HTMLButtonElement, KeyboardEvent>;
  children: JSX.Element;
  /** page number this refers to, not enumerable, allows to use props.page to get the page number */
  readonly page?: number;
}[];

export const PAGINATION_DEFAULTS = {
  pages: 1,
  maxPages: 10,
  showDisabled: true,
  showFirst: true,
  showPrev: true,
  showNext: true,
  showLast: true,
  firstContent: "|<",
  prevContent: "<",
  nextContent: ">",
  lastContent: ">|",
  firstAriaLabel: "First page",
  prevAriaLabel: "Previous page",
  nextAriaLabel: "Next page",
  lastAriaLabel: "Last page",
  ellipsisContent: "...",
} as const;

const normalizeOption = (
  key: "showFirst" | "showPrev" | "showNext" | "showLast",
  value: PaginationOptions["showFirst" | "showPrev" | "showNext" | "showLast"],
  page: number,
  pages: number,
) =>
  typeof value === "boolean"
    ? value
    : typeof value === "function"
      ? value(page, pages)
      : PAGINATION_DEFAULTS[key];

/**
 * Creates a reactive pagination to fill your layout with.
 * @param options Options to configure the pagination. Can be a reactive signal. See {@link PaginationOptions}
 * @returns A tuple of props, page and setPage. Props is an array of props to spread on each button. (See {@link PaginationProps}) Page is the current page number. setPage is a function to set the page number.
 * ```ts
 * [props: Accessor<PaginationProps>, page: Accessor<number>, setPage: Setter<number>]
 * ```
 * @example
 * ```tsx
 * const [paginationProps, page, setPage] = createPagination({ pages: 100 });
 *
 * createEffect(
 *   () => page(),
 *   page => console.log(page),
 * );
 *
 * <nav class="pagination">
 *   <For each={paginationProps()}>{props => <button {...props} />}</For>
 * </nav>
 * ```
 */
export const createPagination = (
  options?: MaybeAccessor<PaginationOptions>,
): [props: Accessor<PaginationProps>, page: Accessor<number>, setPage: Setter<number>] => {
  const opts = createMemo(() => Object.assign({}, PAGINATION_DEFAULTS, access(options)));

  // ownedWrite allows setPage to be called from event handlers and reactive scopes
  const [rawPage, setPage] = wrapSetter(
    createSignal<number>(untrack(() => opts().initialPage) || 1, { ownedWrite: true }),
    setter =>
      (p: number | ((prev: number) => number)): number => {
        const n = typeof p === "function" ? p(page()) : p;
        if (n < 1) return setter(1);
        const pages = opts().pages;
        if (n > pages) return setter(pages);
        return setter(n);
      },
  );

  // Clamp page to valid range reactively — handles page count decreasing below current page
  const page: Accessor<number> = createMemo(() => Math.max(1, Math.min(rawPage(), opts().pages)));

  const goPage = (p: number | ((p: number) => number), ev: KeyboardEvent) => {
    // select the parent before we might get detached
    let parent = ev.currentTarget,
      current;
    while (parent instanceof HTMLElement && parent.childElementCount < 3)
      parent = parent.parentNode;
    setPage(p);
    flush();
    // select the current page
    if (parent) {
      while (
        parent instanceof HTMLElement &&
        !(current = parent.querySelector('[aria-current="page"]'))
      )
        parent = parent.parentNode;
      current instanceof HTMLElement && current.focus();
    }
  };

  const onKeyUp = (pageNo: number, ev: KeyboardEvent) =>
    (
      ({
        ArrowLeft: () => goPage(p => p - 1, ev),
        ArrowRight: () => goPage(p => p + 1, ev),
        Home: () => goPage(1, ev),
        End: () => goPage(opts().pages, ev),
        Space: () => goPage(pageNo, ev),
        Return: () => goPage(pageNo, ev),
      })[ev.key] || noop
    )();

  const maxPages = createMemo(() => Math.min(opts().maxPages, opts().pages));

  const pages = createMemo<PaginationProps>(prev =>
    [...Array(opts().pages)].map(
      (_, i) =>
        (prev ?? [])[i] ||
        ((pageNo: number) =>
          Object.defineProperties(
            isServer
              ? { children: pageNo.toString() }
              : {
                  children: pageNo.toString(),
                  onClick: [setPage, pageNo] as const,
                  onKeyUp: [onKeyUp, pageNo] as const,
                },
            {
              "aria-current": {
                get: () => (page() === pageNo ? "page" : undefined),
                set: noop,
                enumerable: true,
              },
              page: { value: pageNo, enumerable: false },
            },
          ))(i + 1),
    ),
  );
  const first = Object.defineProperties(
    isServer
      ? ({} as PaginationProps[number])
      : ({
          onClick: [setPage, 1] as const,
          onKeyUp: [onKeyUp, 1] as const,
        } as unknown as PaginationProps[number]),
    {
      disabled: { get: () => page() <= 1, set: noop, enumerable: true },
      children: { get: () => opts().firstContent, set: noop, enumerable: true },
      "aria-label": { get: () => opts().firstAriaLabel, set: noop, enumerable: true },
      page: { value: 1, enumerable: false },
    },
  );
  const back = Object.defineProperties(
    isServer
      ? ({} as PaginationProps[number])
      : ({
          onClick: () => setPage(p => (p > 1 ? p - 1 : p)),
          onKeyUp: (ev: KeyboardEvent) => onKeyUp(page() - 1, ev),
        } as unknown as PaginationProps[number]),
    {
      disabled: { get: () => page() <= 1, set: noop, enumerable: true },
      children: { get: () => opts().prevContent, set: noop, enumerable: true },
      "aria-label": { get: () => opts().prevAriaLabel, set: noop, enumerable: true },
      page: { get: () => Math.max(1, page() - 1), enumerable: false },
    },
  );
  const next = Object.defineProperties(
    isServer
      ? ({} as PaginationProps[number])
      : ({
          onClick: () => setPage(p => (p < opts().pages ? p + 1 : p)),
          onKeyUp: (ev: KeyboardEvent) => onKeyUp(page() - 1, ev),
        } as unknown as PaginationProps[number]),
    {
      disabled: { get: () => page() >= opts().pages, set: noop, enumerable: true },
      children: { get: () => opts().nextContent, set: noop, enumerable: true },
      "aria-label": { get: () => opts().nextAriaLabel, set: noop, enumerable: true },
      page: { get: () => Math.min(opts().pages, page() + 1), enumerable: false },
    },
  );
  const last = Object.defineProperties(
    isServer
      ? ({} as PaginationProps[number])
      : ({
          onClick: () => setPage(opts().pages),
          onKeyUp: (ev: KeyboardEvent) => onKeyUp(opts().pages, ev),
        } as unknown as PaginationProps[number]),
    {
      disabled: { get: () => page() >= opts().pages, set: noop, enumerable: true },
      children: { get: () => opts().lastContent, set: noop, enumerable: true },
      "aria-label": { get: () => opts().lastAriaLabel, set: noop, enumerable: true },
      page: { get: () => opts().pages, enumerable: false },
    },
  );
  const jumpBack = Object.defineProperties(
    isServer
      ? ({} as PaginationProps[number])
      : ({
          onClick: () => setPage(Math.max(1, page() - (opts().jumpPages || Infinity))),
          onKeyUp: (ev: KeyboardEvent) => onKeyUp(page() - (opts().jumpPages || Infinity), ev),
        } as unknown as PaginationProps[number]),
    {
      disabled: {
        get: () => page() - (opts().jumpPages || Infinity) < 0,
        set: noop,
        enumerable: true,
      },
      children: { get: () => `-${opts().jumpPages}`, set: noop, enumerable: true },
      page: { get: () => Math.max(1, page() - (opts().jumpPages || Infinity)), enumerable: false },
    },
  );
  const jumpForth = Object.defineProperties(
    isServer
      ? ({} as PaginationProps[number])
      : ({
          onClick: () => setPage(Math.min(opts().pages, page() + (opts().jumpPages || Infinity))),
          onKeyUp: (ev: KeyboardEvent) =>
            onKeyUp(Math.min(opts().pages, page() + (opts().jumpPages || Infinity)), ev),
        } as unknown as PaginationProps[number]),
    {
      disabled: {
        get: () => page() + (opts().jumpPages || Infinity) > opts().pages,
        set: noop,
        enumerable: true,
      },
      children: { get: () => `+${opts().jumpPages}`, set: noop, enumerable: true },
      page: {
        get: () => Math.min(opts().pages, page() + (opts().jumpPages || Infinity)),
        enumerable: false,
      },
    },
  );
  const ellipsis = Object.defineProperties({ inert: true } as unknown as PaginationProps[number], {
    children: {
      // Read through `opts()` per access: choosing the getter at creation reads the option
      // at the top level of the calling component (STRICT_READ_UNTRACKED) and freezes it.
      get: () => {
        const content = opts().ellipsisContent;
        return typeof content === "function" ? content() : PAGINATION_DEFAULTS.ellipsisContent;
      },
      set: noop,
      enumerable: true,
    },
  });

  // Read through `opts()` on each call rather than once at creation: a top-level read here
  // would freeze the option and warn STRICT_READ_UNTRACKED in the calling component.
  const showEllipsis = () => {
    const opt = opts().showEllipsis;
    // the first and last page, both ellipses and the current page need at least 5 page items
    if (opts().hideEllipsisWithoutRoom && opts().maxPages < 5) return false;
    return typeof opt === "function" ? opt(page(), pages().length) : opt;
  };

  const start = createMemo(() =>
    Math.min(opts().pages - maxPages(), Math.max(1, page() - (maxPages() >> 1)) - 1),
  );
  const showFirst = createMemo(() =>
    normalizeOption("showFirst", opts().showFirst, page(), opts().pages),
  );
  const showPrev = createMemo(() =>
    normalizeOption("showPrev", opts().showPrev, page(), opts().pages),
  );
  const showNext = createMemo(() =>
    normalizeOption("showNext", opts().showNext, page(), opts().pages),
  );
  const showLast = createMemo(() =>
    normalizeOption("showLast", opts().showLast, page(), opts().pages),
  );

  const paginationProps = createMemo<PaginationProps>(() => {
    const firstEllipsis = showEllipsis() && start() > 0;
    const end = start() + maxPages();
    // the last ellipsis takes two page items, so when only the last page is hidden and maxPages
    // is too small to keep the current page in view as well, keep the pages as they are
    const lastEllipsis =
      showEllipsis() && end < pages().length && (end < pages().length - 1 || page() < end - 1);
    const props = [];

    if (showFirst() && !showEllipsis()) props.push(first);
    if (opts().jumpPages) props.push(jumpBack);
    if (showPrev()) props.push(back);
    if (firstEllipsis) props.push(pages()[0], ellipsis);
    props.push(
      ...pages().slice(
        start() + (firstEllipsis ? 2 : 0),
        start() + maxPages() - (lastEllipsis ? 2 : 0),
      ),
    );
    if (lastEllipsis) props.push(ellipsis, pages().at(-1));
    if (showNext()) props.push(next);
    if (opts().jumpPages) props.push(jumpForth);
    if (showLast() && !showEllipsis()) props.push(last);

    return props;
  });

  return [paginationProps, page, setPage];
};

/** A single page's async fetch, gated independently of every other page. */
export type InfiniteScrollPage<T> = {
  /** the fetched items for this page — read inside `<Loading>`/`<Errored>` to gate a subtree on it */
  content: Accessor<T[]>;
  /** true while this page's fetch is in flight */
  fetching: Accessor<boolean>;
  /** the error from this page's last failed fetch, or undefined */
  error: Accessor<unknown>;
  /** re-runs this page's fetcher, clearing its error */
  retry: () => void;
};

/**
 * Provides an easy way to implement infinite scrolling. Each page is its own
 * independent async unit — render it with `<Loading>`/`<Errored>` for
 * idiomatic suspense/retry, or read `fetching`/`error` directly for a
 * boundary-free UI.
 *
 * ```tsx
 * const [pages, loader, { end }] = createInfiniteScroll(fetcher);
 *
 * <For each={pages()}>
 *   {page => (
 *     <Errored fallback={err => <button onClick={page.retry}>Retry: {String(err())}</button>}>
 *       <Loading fallback={<Skeleton />}>
 *         <For each={page.content()}>{item => <Row item={item} />}</For>
 *       </Loading>
 *     </Errored>
 *   )}
 * </For>
 * <Show when={!end()}><div ref={loader} /></Show>
 * ```
 * @param fetcher `(page: number) => Promise<T[]>`
 * @param options.initialPageCount how many pages to request up front, fetched the same way further pages are — defaults to 0 on the server (opt in for SSR content/SEO) and 1 in the browser (when created while hydrating: 0, then 1 in the next frame)
 * @return `pages()` is an accessor for the `{ content, fetching, error, retry }` bundle of every page requested so far, in order — feed directly to `<For>`
 * @return `loader` is a ref function to attach to the sentinel element that triggers loading more
 * @method `pageCount` is an accessor for the number of pages requested
 * @method `setPageCount` allows manually growing or jumping the requested page count
 * @method `end` is true once a page fetch returns zero items
 * @method `reset` disposes every page and starts over from the first page
 */
export function createInfiniteScroll<T>(
  fetcher: (page: number) => Promise<T[]>,
  options?: { initialPageCount?: number },
): [
  pages: Accessor<InfiniteScrollPage<T>[]>,
  loader: (el: Element) => void | (() => void),
  options: {
    pageCount: Accessor<number>;
    setPageCount: Setter<number>;
    end: Accessor<boolean>;
    reset: () => void;
  },
] {
  const initialPageCount = options?.initialPageCount ?? (isServer ? 0 : 1);
  // Without an explicit initialPageCount, the server rendered no pages. A client created while
  // hydrating must start from the same zero pages (or the first page's elements find no
  // server-rendered twin), and requests the browser default in the next frame (#1181). The pass
  // that hydrates it is synchronous, so the frame runs after it; it doesn't wait for streamed
  // boundaries still pending elsewhere on the page, which claim with Solid's snapshot of the
  // server-time count and then update.
  const startsAtServerCount = !isServer && options?.initialPageCount === undefined && isHydrating();
  // ownedWrite allows setters to be called from reactive scopes and event handlers.
  // createServerSafeSignal: pages requested up front on the server settle their fetch state
  // there too, and a setter must not run during a server render (`SERVER_WRITE`).
  const [pageCount, setPageCount] = createServerSafeSignal(
    startsAtServerCount ? 0 : initialPageCount,
    { ownedWrite: true },
  );
  const [end, setEnd] = createServerSafeSignal(false, { ownedWrite: true });
  // Bumped by reset() so every page key changes shape — a page index alone
  // wouldn't work as a mapArray key here, since going from e.g. 5 pages
  // straight to 1 in a single write never makes index 0 "leave" the list,
  // so mapArray would keep the stale, already-settled page cached.
  const [generation, setGeneration] = createServerSafeSignal(0, { ownedWrite: true });

  // Set by the IO block below (browser only); re-observes the sentinel after
  // a page resolves so IO fires again if it's still in the viewport — this
  // auto-fills the viewport before handing off to the user's scroll.
  let reobserve = noop;

  const pageKeys = createMemo(() => {
    const gen = generation();
    return Array.from({ length: pageCount() }, (_, i) => `${gen}:${i}`);
  });

  // mapArray (the primitive <For> itself is built on) caches per key and
  // disposes a key's whole reactive scope — including the effects below —
  // the moment it drops out of the list, so shrinking pageCount can't leak.
  // Its mapFn also runs eagerly on a list change rather than waiting for a
  // read, so a page's fetch starts the instant it's requested regardless of
  // whether the consumer's JSX has rendered `pages()` yet.
  const pages = mapArray(pageKeys, key => {
    const index = Number(key.slice(key.indexOf(":") + 1));

    const [fetching, setFetching] = createServerSafeSignal(true, { ownedWrite: true });
    const [error, setError] = createServerSafeSignal<unknown>(undefined, { ownedWrite: true });
    // Bumped on retry so `content` (below) re-reads the latest `request`.
    const [attempt, setAttempt] = createServerSafeSignal(0, { ownedWrite: true });

    // The primitive owns the promise directly (rather than calling
    // `fetcher` from inside an async `createMemo`) because the framework's
    // `NotReadyError`/boundary plumbing for *rejections* relies on internal
    // queueing that isn't part of the public API — a plain `.then`/`.catch`
    // here is the reliable way to get `fetching`/`error`. `content` still
    // hands back the same promise, so `<Loading>`/`<Errored>` work normally
    // for JSX consumers that want them.
    // Captured once per page — mapArray disposes this owner when the page's
    // key drops out of pageKeys, and a fetch can still be in flight then.
    const owner = getOwner();
    const stale = (thisRequest: Promise<T[]>) =>
      thisRequest !== request || (owner != null && isDisposed(owner)); // superseded by a retry, or page disposed

    let request!: Promise<T[]>;
    const startRequest = () => {
      setFetching(true);
      setError(undefined);
      // A fetcher that throws synchronously (instead of returning a rejected
      // promise) is normalized to a rejection here so it still lands in
      // `.catch` below rather than escaping through mapArray's mapFn.
      let thisRequest: Promise<T[]>;
      try {
        thisRequest = fetcher(index);
      } catch (err) {
        thisRequest = Promise.reject(err);
      }
      request = thisRequest;
      thisRequest
        .then(value => {
          if (stale(thisRequest)) return;
          setFetching(false);
          if (value.length === 0) setEnd(true);
          else if (index === pageCount() - 1) reobserve();
        })
        .catch(err => {
          if (stale(thisRequest)) return;
          setFetching(false);
          setError(err);
        });
    };

    // Runs before `content` below so its first, eager computation already
    // sees a populated `request` — otherwise it caches a plain `undefined`
    // (not yet a thenable) and never revisits it.
    startRequest();

    const content = createMemo(() => {
      attempt();
      return request;
    });

    return {
      content,
      fetching,
      error,
      retry: () => {
        startRequest();
        setAttempt(a => a + 1);
      },
    };
  });

  function reset() {
    setEnd(false);
    setGeneration(g => g + 1);
    setPageCount(initialPageCount);
  }

  let add: (el: Element) => void | (() => void) = noop;
  if (!isServer) {
    if (startsAtServerCount) afterHydration(() => setPageCount(p => Math.max(p, initialPageCount)));
    let sentinelEl: Element | null = null;
    const io = new IntersectionObserver(e => {
      if (e.length === 0 || !e[0]!.isIntersecting || end()) return;
      // Don't outrun the last requested page: wait for it to settle, and
      // don't auto-advance past a failed one — call `retry` on it instead.
      const last = pages().at(-1);
      if (!last || last.fetching() || last.error()) return;
      setPageCount(p => p + 1);
    });
    onCleanup(() => io.disconnect());
    let current: object | null = null;
    add = (el: Element) => {
      // The ref callback can't call onCleanup; io.disconnect() above covers owner disposal.
      if (sentinelEl && sentinelEl !== el) io.unobserve(sentinelEl);
      const attachment = {};
      current = attachment;
      sentinelEl = el;
      io.observe(el);
      return () => {
        // One-shot, and a no-op once a newer attachment has taken over.
        if (current !== attachment) return;
        current = null;
        io.unobserve(el);
        sentinelEl = null;
      };
    };
    reobserve = () => {
      const el = sentinelEl;
      if (el) {
        io.unobserve(el);
        io.observe(el);
      }
    };
  }

  return [pages, add, { pageCount, setPageCount, end, reset }];
}
