import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from "vitest";
import { flush } from "solid-js";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";

// createPagination backs its return value with several render-body createMemo calls
// (opts, page, pages, start/showFirst/showPrev/showNext/showLast, paginationProps) — the same
// class of construct hope-ui's solid-primitives-eval.md flags as a hydration-id hazard, and the
// single most memo-heavy example across the packages that pattern was found in. Renders through
// the real, standard @solidjs/web renderToString + hydrate pipeline with the package resolved
// from its published `dist` build.
const APP_SOURCE = `
import { createPagination } from "@solid-primitives/pagination";
import { For } from "solid-js";

export default function App() {
  const [paginationProps] = createPagination({ pages: 5, initialPage: 2 });
  return (
    <nav id="out">
      <For each={paginationProps()}>{props => <button {...props} />}</For>
    </nav>
  );
}
`;

describe("createPagination hydration round trip", () => {
  let result: HydrationRoundTripResult | undefined;

  afterEach(() => {
    result?.cleanup();
    result = undefined;
  });

  it("server-renders the pagination buttons", async () => {
    result = await renderHydrationRoundTrip(APP_SOURCE, import.meta.dirname);
    expect(result.html).toContain("<button");
  });

  it("hydrates without any console error or warning", async () => {
    result = await renderHydrationRoundTrip(APP_SOURCE, import.meta.dirname);
    expect(result.consoleMessages).toEqual([]);
  });

  it("hydrates the DOM with the correct current-page button marked aria-current", async () => {
    result = await renderHydrationRoundTrip(APP_SOURCE, import.meta.dirname);
    const current = result.container.querySelector('[aria-current="page"]');
    expect(current?.textContent).toBe("2");
  });
});

// createInfiniteScroll defaults to no pages on the server (it has no viewport to fill) and one
// page in the browser. While hydrating, the client must start from the server's zero pages, or
// the first page's elements find no server-rendered twin and are created detached (#1181); the
// first page is requested in the next frame.
describe("createInfiniteScroll hydration", () => {
  const original = (globalThis as any).IntersectionObserver;
  beforeAll(() => {
    (globalThis as any).IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    };
  });
  afterAll(() => {
    (globalThis as any).IntersectionObserver = original;
  });

  // The first page is requested in the frame after the pass that hydrated the primitive, not
  // once the whole page has hydrated: a streamed boundary still pending elsewhere must not hold it
  // back (see test/staged-stream.test.tsx).
  it("starts with the server's page count and requests the first page in the next frame", async () => {
    const requested: number[] = [];
    (globalThis as any).__pgRequested = requested;
    const frames = stubAnimationFrames();
    const result = await renderHydrationRoundTrip(
      `import { For, untrack } from "solid-js";
import { createInfiniteScroll } from "@solid-primitives/pagination";
export default function App() {
  const [pages, , { pageCount }] = createInfiniteScroll(page => {
    (globalThis as any).__pgRequested?.push(page);
    return new Promise<number[]>(() => {});
  });
  (globalThis as any).__pgCount = pageCount;
  (globalThis as any).__pgAtHydration = untrack(pageCount);
  return (
    <div>
      <b id="count">{pageCount()}</b>
      <For each={pages()}>{() => <i class="pg">page</i>}</For>
      <p id="sib" ref={el => { el.dataset.hydrated = "yes"; }}>after</p>
    </div>
  );
}`,
      import.meta.dirname,
    );
    const g = globalThis as any;
    try {
      flush();
      expect(result.consoleMessages).toEqual([]);
      expect(result.container.querySelector<HTMLElement>("#sib")!.dataset.hydrated).toBe("yes");
      const pageCount = g.__pgCount as () => number;
      // The server rendered no pages; the hydrating client read the same, and requested nothing
      // during hydration.
      expect(g.__pgAtHydration).toBe(0);
      expect(pageCount()).toBe(0);
      expect(requested).toEqual([]);
      // In the next frame, the browser default of one page applies.
      await frames.flush();
      flush();
      expect(pageCount()).toBe(1);
      expect(result.container.querySelector("#count")!.textContent).toBe("1");
      expect(result.container.querySelectorAll(".pg")).toHaveLength(1);
      expect(requested).toEqual([0]);
    } finally {
      result.cleanup();
      vi.unstubAllGlobals();
      delete g.__pgRequested;
      delete g.__pgCount;
      delete g.__pgAtHydration;
    }
  });

  it("an explicit initialPageCount is used on both sides", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { createInfiniteScroll } from "@solid-primitives/pagination";`,
        setup: `const [, , { pageCount }] = createInfiniteScroll(() => new Promise<number[]>(() => {}), {
    initialPageCount: 2,
  });`,
        body: `<b id="count">{pageCount()}</b>`,
        inspect: container => {
          expect(container.querySelector("#count")!.textContent).toBe("2");
        },
      },
      import.meta.dirname,
    ));
});
