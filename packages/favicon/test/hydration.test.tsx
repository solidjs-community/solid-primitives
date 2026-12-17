import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
} from "../../../scripts/test-utils/hydration-harness.ts";
import {
  installCanvasMock,
  installImageMock,
  installMatchMediaMock,
  setPrefersColorScheme,
} from "./setup.ts";

// jsdom has no matchMedia, canvas or image decoding: install the package's mocks (setup.ts), and
// restore matchMedia after, since other packages' suites share this worker (isolate: false).
const originalMatchMedia = window.matchMedia;
beforeAll(() => {
  installCanvasMock();
  installImageMock();
  installMatchMediaMock();
});
afterEach(() => {
  delete (globalThis as any).__faviconReads;
  delete (globalThis as any).__faviconBadge;
  setPrefersColorScheme("light");
  document.head.querySelectorAll("link[rel=icon]").forEach(el => el.remove());
});
afterAll(() => {
  window.matchMedia = originalMatchMedia;
});

const imports = `import { createSignal, untrack } from "solid-js";
import {
  createFavicon,
  createFaviconScheme,
  createFaviconAnimation,
  createFaviconBadge,
  createFaviconProgress,
  FaviconLink,
} from "@solid-primitives/favicon";`;

const resolved = (href: string) => new URL(href, document.baseURI).href;

/** Values the fixture's setup read while hydrating, stored on `globalThis` by `record(...)`. */
const takeReads = (): Record<string, unknown> => {
  const reads = (globalThis as any).__faviconReads ?? {};
  delete (globalThis as any).__faviconReads;
  return reads;
};
const record = `const record = (key: string, value: unknown) => (((globalThis as any).__faviconReads ??= {})[key] = value);`;

// The server returns stubs and creates no reactive nodes; every node the client creates after
// its `isServer` guard must be transparent, or every later sibling misses its hydration id
// (#1181).
describe("favicon hydration: ids", () => {
  const cases: [string, string][] = [
    ["createFavicon(string)", `createFavicon("/a.svg");`],
    ["createFavicon(accessor)", `createFavicon(() => "/a.svg");`],
    ["createFaviconScheme(icons)", `createFaviconScheme({ light: "/l.svg", dark: "/d.svg" });`],
    [
      "createFaviconScheme(accessor)",
      `createFaviconScheme(() => ({ light: "/l.svg", dark: "/d.svg" }));`,
    ],
    ["createFaviconAnimation(frames)", `createFaviconAnimation(["/1.png", "/2.png"]);`],
    ["createFaviconAnimation(accessor)", `createFaviconAnimation(() => ["/1.png", "/2.png"]);`],
    ["createFaviconBadge(href, value)", `createFaviconBadge("/a.png", 3);`],
    ["createFaviconBadge(href, accessor)", `createFaviconBadge("/a.png", () => 3);`],
    ["createFaviconBadge(accessor, value)", `createFaviconBadge(() => "/a.png", 3);`],
    ["createFaviconProgress(href, accessor)", `createFaviconProgress("/a.png", () => 0.5);`],
  ];

  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );

  it("FaviconLink claims its server-rendered <link>", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: ``,
        body: `<FaviconLink href="/a.svg" />`,
        inspect: container => {
          const links = container.querySelectorAll("link[rel=icon]");
          expect(links).toHaveLength(1);
          expect(links[0]!.getAttribute("href")).toBe("/a.svg");
        },
      },
      import.meta.dirname,
    ));
});

// The server can't resolve hrefs against `document.baseURI` or query `prefers-color-scheme`, so
// it renders the raw href and the light scheme. While claiming, the client must read the same,
// then switch to its own value once its claim is over.
describe("favicon hydration: values read during render", () => {
  it.each([
    ["string", `"/a.svg"`],
    ["accessor", `() => "/a.svg"`],
  ])("createFavicon(%s) reads the server's href while hydrating", (_, arg) =>
    expectPrimitiveHydrates(
      {
        imports: `${imports}\n${record}`,
        setup: `const href = createFavicon(${arg});
  record("href", untrack(href));`,
        body: `<b id="href">{href()}</b>`,
        inspect: container => {
          expect(takeReads()).toEqual({ href: "/a.svg" });
          flush();
          expect(container.querySelector("#href")!.textContent).toBe(resolved("/a.svg"));
        },
      },
      import.meta.dirname,
    ),
  );

  it.each([
    ["icons", `{ light: "/l.svg", dark: "/d.svg" }`],
    ["accessor", `() => ({ light: "/l.svg", dark: "/d.svg" })`],
  ])("createFaviconScheme(%s) reads the server's light scheme while hydrating", (_, arg) => {
    setPrefersColorScheme("dark");
    return expectPrimitiveHydrates(
      {
        imports: `${imports}\n${record}`,
        setup: `const favicon = createFaviconScheme(${arg});
  record("scheme", untrack(favicon.scheme));
  record("href", untrack(favicon.href));`,
        body: `<b id="scheme">{favicon.scheme()}</b><FaviconLink href={favicon.href()} />`,
        inspect: container => {
          expect(takeReads()).toEqual({ scheme: "light", href: "/l.svg" });
          flush();
          expect(container.querySelector("#scheme")!.textContent).toBe("dark");
          expect(container.querySelector("link")!.getAttribute("href")).toBe(resolved("/d.svg"));
        },
      },
      import.meta.dirname,
    );
  });

  it.each([
    ["value", `3`],
    ["accessor", `() => 3`],
  ])("createFaviconBadge(href, %s) reads the server's href while hydrating", (_, arg) =>
    expectPrimitiveHydrates(
      {
        imports: `${imports}\n${record}`,
        setup: `const href = createFaviconBadge("/a.png", ${arg});
  (globalThis as any).__faviconBadge = href;
  record("href", untrack(href));`,
        body: `<b id="href">{href()}</b>`,
        inspect: container => {
          expect(takeReads()).toEqual({ href: "/a.png" });
          flush();
          const href = (globalThis as any).__faviconBadge as () => string;
          delete (globalThis as any).__faviconBadge;
          expect(href()).not.toBe("/a.png");
          expect(container.querySelector("#href")!.textContent).toBe(href());
        },
      },
      import.meta.dirname,
    ),
  );

  it.each([
    ["frames", `["/1.png", "/2.png"]`],
    ["accessor", `() => ["/1.png", "/2.png"]`],
  ])("createFaviconAnimation(%s) reads the server's frame and playing while hydrating", (_, arg) =>
    expectPrimitiveHydrates(
      {
        imports: `${imports}\n${record}`,
        setup: `const spinner = createFaviconAnimation(${arg});
  record("frame", untrack(spinner.frame));
  record("playing", untrack(spinner.playing));`,
        body: `<b id="state">{spinner.frame()}:{String(spinner.playing())}</b>`,
        inspect: container => {
          expect(takeReads()).toEqual({ frame: 0, playing: false });
          flush();
          expect(container.querySelector("#state")!.textContent).toBe("0:true");
        },
      },
      import.meta.dirname,
    ),
  );
});

// A primitive created outside hydration (a module-level root runs before hydrate()). Reads made
// while hydrating must still return the server's value, and readers must switch to the client's
// own value once hydration ends, even when that value never changes afterwards.
describe("favicon hydration: created outside hydration", () => {
  it("createFavicon in a module-level root switches to the resolved href", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { createRoot } from "solid-js";
${imports}
const href = createRoot(() => createFavicon("/module.svg"));`,
        setup: ``,
        body: `<b id="href">{href()}</b>`,
        inspect: container => {
          flush();
          expect(container.querySelector("#href")!.textContent).toBe(resolved("/module.svg"));
        },
      },
      import.meta.dirname,
    ));

  it("createFaviconScheme in a module-level root switches to the client's scheme", () => {
    setPrefersColorScheme("dark");
    return expectPrimitiveHydrates(
      {
        imports: `import { createRoot } from "solid-js";
${imports}
const favicon = createRoot(() => createFaviconScheme({ light: "/ml.svg", dark: "/md.svg" }));`,
        setup: ``,
        body: `<b id="scheme">{favicon.scheme()}</b><i id="href">{favicon.href()}</i>`,
        inspect: container => {
          flush();
          expect(container.querySelector("#scheme")!.textContent).toBe("dark");
          expect(container.querySelector("#href")!.textContent).toBe(resolved("/md.svg"));
        },
      },
      import.meta.dirname,
    );
  });
});

// `holdHydration` keeps the page's hydration in progress, as a pending streamed boundary does.
// The reader claims the server DOM with the server's frame and `false` (covered by "values read
// during render" above), but once its own claim is over it is interactive: it must show the
// running animation without waiting for the rest of the page (an earlier version held every read
// until the whole page settled, so an interactive reader stayed stale while any boundary
// streamed). Readers still claiming are covered by staged-stream.test.tsx.
describe("favicon hydration: held hydration", () => {
  it("createFaviconAnimation goes live once its own claim is over", async () => {
    const result = await renderHydrationRoundTrip(
      `import { sharedConfig } from "solid-js";
${imports}
export default function App() {
  (globalThis as any).__releaseHydration = (sharedConfig as any).holdHydration?.();
  const spinner = createFaviconAnimation(["/1.png", "/2.png"], { interval: 5 });
  return <b id="state">{spinner.frame()}:{String(spinner.playing())}</b>;
}`,
      import.meta.dirname,
    );
    try {
      const state = () => result.container.querySelector("#state")!.textContent;
      expect(result.consoleMessages).toEqual([]);
      flush();
      expect(state()).toMatch(/^\d+:true$/);
      // `autoplay`'s interval advances the frame while hydration is still held.
      const first = state();
      for (let waited = 0; state() === first && waited < 500; waited += 5) {
        await new Promise(resolve => setTimeout(resolve, 5));
        flush();
      }
      expect(state()).not.toBe(first);
      expect(state()).toMatch(/^[01]:true$/);
      (globalThis as any).__releaseHydration();
      delete (globalThis as any).__releaseHydration;
      flush();
      expect(state()).toMatch(/^\d+:true$/);
    } finally {
      // Never leave hydration held for the rest of the worker (isolate: false).
      (globalThis as any).__releaseHydration?.();
      delete (globalThis as any).__releaseHydration;
      result.cleanup();
    }
  });
});
