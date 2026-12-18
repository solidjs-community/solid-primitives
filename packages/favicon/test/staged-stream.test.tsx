import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { affects, createRoot } from "solid-js";
import { createFaviconAnimation, createFaviconBadge, createFaviconScheme } from "../src/index.ts";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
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
  setPrefersColorScheme("light");
  delete (globalThis as any).__setHref;
  document.head.querySelectorAll("link[rel=icon]").forEach(el => el.remove());
});
afterAll(() => {
  window.matchMedia = originalMatchMedia;
});

const resolved = (href: string) => new URL(href, document.baseURI).href;
const module = `import { createSignal } from "solid-js";
import { createFavicon, createFaviconScheme, createFaviconAnimation } from "@solid-primitives/favicon";`;

// Values served to an interactive shell and two streamed boundaries, against a real, staged
// stream (scripts/test-utils/reader-scenario.ts). Each case's client value differs from the
// server's, and changes after the shell hydrated (`makeLive`) while both boundaries are pending.
// Tracked reads hold the invariant. A boundary component that also reads a value created outside
// it untracked in its body (setup) makes Solid discard the claimed server DOM and render that
// boundary again, silently, with the right values (pinned; see #1199).
const cases: {
  name: string;
  /** Defines `create: () => () => unknown`, called once for the shell. */
  create: string;
  makeLive: () => void | Promise<void>;
  server: string;
  live: () => string;
}[] = [
  {
    name: "createFaviconScheme().scheme",
    create: `const create = () => createFaviconScheme({ light: "/l.svg", dark: "/d.svg" }).scheme;`,
    makeLive: () => setPrefersColorScheme("dark"),
    server: "light",
    live: () => "dark",
  },
  {
    name: "createFaviconScheme().href",
    create: `const create = () => createFaviconScheme({ light: "/l.svg", dark: "/d.svg" }).href;`,
    makeLive: () => setPrefersColorScheme("dark"),
    server: "/l.svg",
    live: () => resolved("/d.svg"),
  },
  {
    name: "createFavicon(accessor)",
    create: `const create = () => {
    const [href, setHref] = createSignal("/a.svg");
    (globalThis as any).__setHref = setHref;
    return createFavicon(href);
  };`,
    makeLive: () => (globalThis as any).__setHref("/b.svg"),
    server: "/a.svg",
    live: () => resolved("/b.svg"),
  },
  {
    // `autoplay` starts playing during creation, after the claiming read.
    name: "createFaviconAnimation().playing",
    create: `const create = () => createFaviconAnimation(["/1.png", "/2.png"], { interval: 1000 }).playing;`,
    makeLive: () => {},
    server: "false",
    live: () => "true",
  },
];

const pinSetupRead = (report: ReaderReport, server: string, live: string) => {
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe(live);
  expect(report.shell.clickWhilePending).toBe(live);
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, server]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe(live);
  }
  expect(report.final).toEqual({ shell: live, a: live, b: live, click: live });
};

describe("favicon hydration value invariant (staged stream)", () => {
  for (const { name, create, makeLive, server, live } of cases)
    for (const setupRead of [true, false])
      it(`${name} read by the shell and both boundaries (setup read: ${setupRead})`, async () => {
        const report = await runReaderScenario(
          {
            module,
            setup: `${create}
  const read = create();
  const makeLateRead = () => read;`,
            setupRead,
            makeLive,
          },
          import.meta.dirname,
        );
        if (setupRead) pinSetupRead(report, server, live());
        else await expectInvariant(report, { server, live: live() });
      });

  // A scheme created inside each boundary after the client switched to dark: each boundary starts
  // at the server's light scheme and switches to dark once its own pass settles.
  for (const setupRead of [true, false])
    it(`createFaviconScheme created in each boundary (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module,
          setup: `const create = () => createFaviconScheme({ light: "/l.svg", dark: "/d.svg" }).scheme;
  const read = create();
  const makeLateRead = create;`,
          setupRead,
          makeLive: () => setPrefersColorScheme("dark"),
        },
        import.meta.dirname,
      );
      await expectInvariant(report, { server: "light", live: "dark" });
    });

  // A constant href that resolves against document.baseURI on the client only: starts at the
  // server's raw href and switches to the resolved URL in onSettled, without waiting for pending
  // boundaries.
  it("createFavicon with a constant href holds the invariant", async () => {
    const report = await runReaderScenario(
      {
        module,
        setup: `const read = createFavicon("/a.svg");
  const makeLateRead = () => read;`,
        setupRead: false,
      },
      import.meta.dirname,
    );
    await expectInvariant(report, { server: "/a.svg", live: resolved("/a.svg") });
  });

  // Exercises `createCanvasFavicon` through `createFaviconBadge`: server renders the raw href,
  // claiming reads see the raw href, and post-settle draws produce the composited data URL.
  for (const setupRead of [true, false])
    it(`createFaviconBadge (createCanvasFavicon) holds the invariant (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createFaviconBadge } from "@solid-primitives/favicon";
const show = (href: () => string) => () => (href().startsWith("data:mock;") ? "composited" : href());`,
          setup: `const read = show(createFaviconBadge("/a.svg", 3));
  const makeLateRead = () => show(createFaviconBadge("/a.svg", 3));`,
          setupRead,
          makeLive: async () => {
            await new Promise(r => setTimeout(r, 0));
          },
        },
        import.meta.dirname,
      );
      await expectInvariant(report, { server: "/a.svg", live: "composited" });
    });

  it("favicon signal accessors are real Solid sources accepted by affects()", () => {
    createRoot(dispose => {
      const scheme = createFaviconScheme({ light: "/l.svg", dark: "/d.svg" });
      const anim = createFaviconAnimation(["/1.png", "/2.png"], { autoplay: false });
      const badge = createFaviconBadge("/a.svg", 3);
      expect(() => affects(scheme.scheme)).not.toThrow();
      expect(() => affects(anim.frame)).not.toThrow();
      expect(() => affects(anim.playing)).not.toThrow();
      expect(() => affects(badge)).not.toThrow();
      dispose();
    });
  });
});
