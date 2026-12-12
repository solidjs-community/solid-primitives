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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([false, true])(
    "positions an always-mounted floating element after hydration, not inside hydrate() (autoUpdate: %s)",
    async autoUpdate => {
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
      const frames = stubAnimationFrames();
      const rect = vi.spyOn(Element.prototype, "getBoundingClientRect");
      result = await renderHydrationRoundTrip(
        `
import { createSignal } from "solid-js";
import { createFloating } from "@solid-primitives/floating";

export default function App() {
  const [reference, setReference] = createSignal<HTMLElement>();
  const [floating, setFloating] = createSignal<HTMLElement>();
  const position = createFloating({ reference, floating, autoUpdate: ${autoUpdate} });
  return <>
    <button ref={setReference}>anchor</button>
    <div ref={setFloating} style={position.styles()}>{position.isPositioned() ? "positioned" : "waiting"}</div>
    <p ref={el => { el.dataset.bound = "yes"; }}>after</p>
  </>;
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
      expect(rect).not.toHaveBeenCalled();
      expect(result.container.querySelector("div")?.textContent).toBe("waiting");

      await frames.flush();
      expect(rect).toHaveBeenCalled();
      expect(result.container.querySelector("div")?.textContent).toBe("positioned");
    },
  );
});
