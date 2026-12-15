import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";

// jsdom has no matchMedia. Stub one where the `sm` and `lg` breakpoints match; tests share a
// worker (isolate: false), so restore the previous one afterwards.
let matching: string[] = [];
const original = window.matchMedia;
beforeAll(() => {
  window.matchMedia = ((query: string) =>
    Object.assign(new EventTarget(), {
      query,
      media: query,
      matches: matching.some(width => query.includes(width)),
    })) as any;
});
afterAll(() => {
  window.matchMedia = original;
});

let result: HydrationRoundTripResult | undefined;
afterEach(() => {
  result?.cleanup();
  result = undefined;
  vi.unstubAllGlobals();
  delete (globalThis as any).__breakpointKey;
});

const app = (options = "") => `
import { untrack } from "solid-js";
import { createBreakpoints } from "@solid-primitives/media";
export default function App() {
  const matches = createBreakpoints({ sm: "640px", lg: "1024px", xl: "1280px" }${options});
  (globalThis as any).__breakpointKey = untrack(() => String(matches.key));
  return <><b id="key">{String(matches.key)}</b><p ref={el => { el.dataset.bound = "yes"; }}>after</p></>;
}
`;

// The server can't match media queries: it renders the fallback state, and `key` must name the
// last breakpoint that state matches, as the hydrating client computes it from the same state.
// Otherwise the hydrated page keeps the server's `key` text (#1181).
describe("createBreakpoints hydration: matches.key", () => {
  it.each([
    ["the default fallback", "", ["640px", "1024px"], "undefined", "lg"],
    ["the default fallback, nothing matching", "", [], "undefined", "undefined"],
    [
      "a fallbackState",
      `, { fallbackState: { sm: true, lg: false, xl: false } }`,
      ["640px", "1024px", "1280px"],
      "sm",
      "xl",
    ],
  ])("%s", async (_, options, media, serverKey, clientKey) => {
    matching = media as string[];
    const frames = stubAnimationFrames();
    result = await renderHydrationRoundTrip(app(options as string), import.meta.dirname);
    expect(result.consoleMessages).toEqual([]);
    expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");
    expect(result.html).toContain(`>${serverKey}</b>`);
    expect((globalThis as any).__breakpointKey).toBe(serverKey);
    expect(result.container.querySelector("#key")!.textContent).toBe(serverKey);
    // The live media state is applied in the frame after hydration.
    await frames.flush();
    flush();
    expect(result.container.querySelector("#key")!.textContent).toBe(clientKey);
  });
});

// Breakpoints created outside hydration (a module-level root runs before hydrate()) already hold
// the live state. While hydrating, reads must return the server's fallback, and the text must
// still switch to the live state once hydration ends, though the store never changes again.
describe("createBreakpoints hydration: created before hydrate()", () => {
  it("renders the fallback while hydrating, then the live state", async () => {
    matching = ["640px", "1024px"];
    result = await renderHydrationRoundTrip(
      `
import { createRoot, untrack } from "solid-js";
import { createBreakpoints } from "@solid-primitives/media";
const matches = createRoot(() => createBreakpoints({ sm: "640px", lg: "1024px" }));
export default function App() {
  (globalThis as any).__breakpointKey = untrack(() => String(matches.key) + "," + matches.lg);
  return <><b id="key">{String(matches.key)}</b><i id="lg">{String(matches.lg)}</i><p ref={el => { el.dataset.bound = "yes"; }}>after</p></>;
}
`,
      import.meta.dirname,
    );
    expect(result.consoleMessages).toEqual([]);
    expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");
    expect(result.html).toContain(">undefined</b>");
    expect((globalThis as any).__breakpointKey).toBe("undefined,false");
    // The switch is scheduled when hydration ends (a microtask after hydrate()).
    await Promise.resolve();
    await Promise.resolve();
    flush();
    expect(result.container.querySelector("#key")!.textContent).toBe("lg");
    expect(result.container.querySelector("#lg")!.textContent).toBe("true");
  });
});

// The live state is applied a frame after the hydration pass that created the breakpoints. A
// reader served the fallback must switch then, even while another boundary keeps hydration in
// progress (`holdHydration` stands in for it).
describe("createBreakpoints hydration: another boundary still pending", () => {
  it("switches to the live state a frame after its own hydration pass", async () => {
    matching = ["640px", "1024px"];
    const frames = stubAnimationFrames();
    try {
      result = await renderHydrationRoundTrip(
        `
import { sharedConfig } from "solid-js";
import { createBreakpoints } from "@solid-primitives/media";
export default function App() {
  (globalThis as any).__releaseHydration = (sharedConfig as any).holdHydration?.();
  const matches = createBreakpoints({ sm: "640px", lg: "1024px" });
  return <><b id="key">{String(matches.key)}</b><p ref={el => { el.dataset.bound = "yes"; }}>after</p></>;
}
`,
        import.meta.dirname,
      );
      expect(result.consoleMessages).toEqual([]);
      expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");
      expect(result.container.querySelector("#key")!.textContent).toBe("undefined");
      await frames.flush();
      flush();
      expect(result.container.querySelector("#key")!.textContent).toBe("lg");
    } finally {
      // Never leave hydration held for the rest of the worker (isolate: false).
      (globalThis as any).__releaseHydration?.();
      delete (globalThis as any).__releaseHydration;
    }
  });
});
