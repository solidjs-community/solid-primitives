import { afterEach, describe, expect, it } from "vitest";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";

describe("createPressKeepsFocus hydration", () => {
  let result: HydrationRoundTripResult | undefined;

  afterEach(() => {
    result?.cleanup();
    result = undefined;
  });

  it("hydrates when used as a ref and attaches the listeners", async () => {
    result = await renderHydrationRoundTrip(
      `
import { createPressKeepsFocus } from "@solid-primitives/focus";

export default function App() {
  return <><div id="bar" ref={createPressKeepsFocus({ onlyWhenFocused: false })}><button id="bold">B</button></div><p ref={el => { el.dataset.bound = "yes"; }}>after</p></>;
}
`,
      import.meta.dirname,
    );
    expect(result.consoleMessages).toEqual([]);
    result.serverNodes.forEach((node, index) => {
      expect(result!.container.childNodes[index]).toBe(node);
    });
    expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");

    const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    result.container.querySelector("#bold")!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
