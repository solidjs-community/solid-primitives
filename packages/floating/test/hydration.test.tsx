import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";

describe("createFloating hydration", () => {
  let result: HydrationRoundTripResult | undefined;

  afterEach(() => {
    result?.cleanup();
    result = undefined;
    delete (globalThis as any).__mounted;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ["autoUpdate: false", "autoUpdate: false"],
    ["autoUpdate: true", "autoUpdate: true"],
    ["animationFrame polling", "autoUpdate: { animationFrame: true }"],
    [
      "whileElementsMounted",
      "whileElementsMounted: (reference, floating, update) => { (globalThis as any).__mounted.push(reference.tagName); update(); }",
    ],
  ])(
    "positions an always-mounted floating element after hydration, not inside hydrate() (%s)",
    async (_, option) => {
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
      const mounted: string[] = [];
      (globalThis as any).__mounted = mounted;
      const frames = stubAnimationFrames();
      const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
      const style = vi.spyOn(window, "getComputedStyle");
      result = await renderHydrationRoundTrip(
        `
import { createSignal } from "solid-js";
import { createFloating } from "@solid-primitives/floating";

export default function App() {
  const [reference, setReference] = createSignal<HTMLElement>();
  const [floating, setFloating] = createSignal<HTMLElement>();
  const position = createFloating({ reference, floating, ${option} });
  return <section>
    <button ref={setReference}>anchor</button>
    <div ref={setFloating} style={position.styles()}>{position.isPositioned() ? "positioned" : "waiting"}</div>
    <p ref={el => { el.dataset.bound = "yes"; }}>after</p>
  </section>;
}
`,
        import.meta.dirname,
      );
      expect(result.html).toContain("waiting");
      expect(result.consoleMessages).toEqual([]);
      result.serverNodes.forEach((node, index) => {
        expect(result!.container.childNodes[index]).toBe(node);
      });
      expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");
      // Neither positioning nor autoUpdate / whileElementsMounted setup ran inside hydrate().
      expect(rect).not.toHaveBeenCalled();
      expect(style).not.toHaveBeenCalled();
      expect(mounted).toEqual([]);
      expect(result.container.querySelector("div")?.textContent).toBe("waiting");

      await frames.flush();
      expect(rect).toHaveBeenCalled();
      expect(result.container.querySelector("div")?.textContent).toBe("positioned");
      if (option.startsWith("whileElementsMounted")) expect(mounted).toEqual(["BUTTON"]);
    },
  );

  it("still positions on update() once hydrated", async () => {
    const frames = stubAnimationFrames();
    result = await renderHydrationRoundTrip(
      `
import { createSignal } from "solid-js";
import { createFloating } from "@solid-primitives/floating";

export default function App() {
  const [reference, setReference] = createSignal<HTMLElement>();
  const [floating, setFloating] = createSignal<HTMLElement>();
  const position = createFloating({ reference, floating });
  (globalThis as any).__mounted = position;
  return <><button ref={setReference}>anchor</button><div ref={setFloating}>{position.isPositioned() ? "positioned" : "waiting"}</div></>;
}
`,
      import.meta.dirname,
    );
    expect(result.consoleMessages).toEqual([]);
    await frames.flush();
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
    (globalThis as any).__mounted.update();
    expect(rect).toHaveBeenCalled();
  });
});
