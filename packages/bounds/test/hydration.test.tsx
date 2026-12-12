import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";

describe("bounds hydration", () => {
  let result: HydrationRoundTripResult | undefined;

  afterEach(() => {
    result?.cleanup();
    result = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(["accessor", "element"])(
    "hydrates the %s target and measures it after hydration, not inside hydrate()",
    async path => {
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
      const frames = stubAnimationFrames();
      const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
      result = await renderHydrationRoundTrip(
        `
import { createSignal } from "solid-js";
import { isServer } from "@solidjs/web";
import { createElementBounds } from "@solid-primitives/bounds";

export default function App() {
  const [target, setTarget] = createSignal<HTMLDivElement>();
  const bounds = createElementBounds(${path === "accessor" ? "target" : 'isServer ? undefined as any : document.getElementById("measured")!'});
  return <><div id="measured" ref={setTarget}>measured</div><span>{bounds.width ?? "waiting"}</span><p ref={el => { el.dataset.bound = "yes"; }}>after bounds</p></>;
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
      expect(result.container.querySelector("span")?.textContent).toBe("waiting");

      await frames.flush();
      expect(rect).toHaveBeenCalled();
      expect(result.container.querySelector("span")?.textContent).toBe("0");
    },
  );
});
