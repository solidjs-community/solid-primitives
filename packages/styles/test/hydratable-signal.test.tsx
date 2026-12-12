import { afterEach, expect, it, vi } from "vitest";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";

let result: HydrationRoundTripResult | undefined;
afterEach(() => {
  result?.cleanup();
  result = undefined;
  vi.unstubAllGlobals();
});

it("createRemSize keeps hydration ids aligned with the server", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const frames = stubAnimationFrames();
  result = await renderHydrationRoundTrip(
    `
import { createRemSize } from "@solid-primitives/styles";
export default function App() {
  const v = createRemSize();
  return <><span>{String(v())}</span><p ref={el => { el.dataset.bound = "yes"; }}>after</p></>;
}
`,
    import.meta.dirname,
  );
  expect(result.consoleMessages).toEqual([]);
  expect(result.container.querySelector("p")).toBe(result.serverNodes[1]);
  expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");
  // The client value is read in the next frame, not inside hydrate().
  expect(frames.pending).toBeGreaterThan(0);
  await frames.flush();
});
