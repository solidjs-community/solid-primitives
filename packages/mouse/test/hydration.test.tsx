import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";

describe("createPositionToElement hydration", () => {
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
      const frames = stubAnimationFrames();
      const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
      result = await renderHydrationRoundTrip(
        `
import { createSignal } from "solid-js";
import { isServer } from "@solidjs/web";
import { createPositionToElement } from "@solid-primitives/mouse";

export default function App() {
  const [target, setTarget] = createSignal<HTMLDivElement>();
  const pos = createPositionToElement(${path === "accessor" ? "target" : 'isServer ? undefined as any : document.getElementById("measured")!'}, () => ({ x: 5, y: 5 }));
  return <><div id="measured" ref={setTarget}>measured</div><span>{String(pos.isInside)}</span><p ref={el => { el.dataset.bound = "yes"; }}>after</p></>;
}
`,
        import.meta.dirname,
      );
      expect(result.consoleMessages).toEqual([]);
      result.serverNodes.forEach((node, index) => {
        expect(result!.container.childNodes[index]).toBe(node);
      });
      expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");
      expect(rect).not.toHaveBeenCalled();

      await frames.flush();
      expect(rect).toHaveBeenCalled();
    },
  );
});
