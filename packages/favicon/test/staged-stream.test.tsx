import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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

  // A scheme created inside each boundary after the client switched to dark: the boundary claims
  // with the server's light scheme, and its value never changes afterwards, so only the end of
  // the page's hydration re-runs it. `a` stays light while `b` is pending; `b`, the last
  // boundary, goes live as the page settles. Pinned until a reader can learn that its own claim
  // ended (#1199).
  for (const setupRead of [true, false])
    it(`pinned: createFaviconScheme created in each boundary (setup read: ${setupRead})`, async () => {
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
      expect(report.consoleMessages).toEqual([]);
      expect(report.shell).toEqual({
        reusedServerNode: true,
        textWhilePending: "dark",
        clickWhilePending: "dark",
      });
      for (const name of ["a", "b"] as const) {
        expect(report[name].reusedServerNode).toBe(true);
        expect(report[name].reads[0]).toEqual([true, "light"]);
        if (setupRead) expect(report[name].setupRead).toEqual([true, "light"]);
      }
      expect(report.a.textAfterResume).toBe("light");
      expect(report.b.textAfterResume).toBe("dark");
      expect(report.final).toEqual({ shell: "dark", a: "dark", b: "dark", click: "dark" });
    });

  // A client value that differs from the server's from the start and never changes afterwards
  // (here: `createFavicon`'s href, resolved against `document.baseURI` on the client only). A
  // reader served the server's value has nothing to re-run it but the end of the page's
  // hydration, which waits for every streamed boundary: the shell's text stays on the server's
  // href while a boundary is pending (an event handler, run outside hydration, reads the live
  // one), and so does `a` once its claim is over. Pinned until a reader can learn that its own
  // claim ended (#1199).
  it("pinned: a value that never changes stays on the server's until the page settles", async () => {
    const report = await runReaderScenario(
      {
        module,
        setup: `const read = createFavicon("/a.svg");
  const makeLateRead = () => read;`,
        setupRead: false,
      },
      import.meta.dirname,
    );
    const live = resolved("/a.svg");
    expect(report.consoleMessages).toEqual([]);
    expect(report.shell).toEqual({
      reusedServerNode: true,
      textWhilePending: "/a.svg",
      clickWhilePending: live,
    });
    expect(report.a.reads[0]).toEqual([true, "/a.svg"]);
    expect(report.a.reusedServerNode).toBe(true);
    expect(report.a.textAfterResume).toBe("/a.svg");
    expect(report.b.reads[0]).toEqual([true, "/a.svg"]);
    expect(report.b.reusedServerNode).toBe(true);
    expect(report.b.textAfterResume).toBe(live);
    expect(report.final).toEqual({ shell: live, a: live, b: live, click: live });
  });
});
