import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";

describe("createScrollPosition hydration", () => {
  let result: HydrationRoundTripResult | undefined;

  afterEach(() => {
    result?.cleanup();
    result = undefined;
    vi.unstubAllGlobals();
  });

  it.each([
    ["window", "createScrollPosition()"],
    ["accessor", "createScrollPosition(target)"],
  ])("hydrates a %s target and reads it after hydration, not inside hydrate()", async (_, call) => {
    // vitest's jsdom globals don't make `window instanceof Window` true; getScrollPosition needs it.
    vi.stubGlobal("Window", window.constructor);
    const frames = stubAnimationFrames();
    const reads: boolean[] = [];
    (globalThis as any).__reads = reads;
    result = await renderHydrationRoundTrip(
      `
import { createSignal } from "solid-js";
import { isServer } from "@solidjs/web";
import { createScrollPosition } from "@solid-primitives/scroll";

export default function App() {
  const [target, setTarget] = createSignal<HTMLDivElement>();
  if (!isServer) {
    const reads = (globalThis as any).__reads;
    const desc = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    Object.defineProperty(window, "scrollY", { configurable: true, get: () => (reads.push(true), 7) });
    Object.defineProperty(HTMLDivElement.prototype, "scrollTop", { configurable: true, get() { reads.push(true); return 7; }, set: desc.set });
  }
  const pos = ${call};
  return <><div ref={setTarget}>scroller</div><span>{pos.y}</span><p ref={el => { el.dataset.bound = "yes"; }}>after scroll</p></>;
}
`,
      import.meta.dirname,
    );
    try {
      expect(result.consoleMessages).toEqual([]);
      result.serverNodes.forEach((node, index) => {
        expect(result!.container.childNodes[index]).toBe(node);
      });
      expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");
      expect(reads).toEqual([]);
      expect(result.container.querySelector("span")?.textContent).toBe("0");

      await frames.flush();
      expect(reads.length).toBeGreaterThan(0);
      expect(result.container.querySelector("span")?.textContent).toBe("7");
    } finally {
      delete (window as any).scrollY;
      delete (HTMLDivElement.prototype as any).scrollTop;
      delete (globalThis as any).__reads;
    }
  });
});
