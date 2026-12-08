import { flush } from "solid-js";
import { expect, it, vi } from "vitest";
import { renderHydrationRoundTrip } from "../../../scripts/test-utils/hydration-harness.ts";

const APP_SOURCE = `
import { createPresence } from "@solid-primitives/presence";
import { createSignal, Show } from "solid-js";

export default function App() {
  const [active, setActive] = createSignal<string | undefined>("present");
  const { isMounted, isVisible, mountedItem } = createPresence(() => active(), {
    transitionDuration: 0,
  });

  return (
    <div>
      <button type="button" onClick={() => setActive(item => (item ? undefined : "present"))}>
        toggle
      </button>
      <Show when={isMounted()}>
        <span hidden={!isVisible()}>{mountedItem()}</span>
      </Show>
    </div>
  );
}
`;

it("hydrates createPresence and unmounts a zero-duration exit in the same flush", async () => {
  const result = await renderHydrationRoundTrip(APP_SOURCE, import.meta.dirname);
  const consoleError = vi.spyOn(console, "error");
  try {
    expect(result.html).toContain("present");
    expect(result.consoleMessages).toEqual([]);
    expect(result.container.querySelector("span:not([hidden])")?.textContent).toBe("present");

    result.container.querySelector("button")?.click();
    flush();

    expect(result.container.querySelector("span")).toBeNull();
    expect(consoleError).not.toHaveBeenCalled();
  } finally {
    consoleError.mockRestore();
    result.cleanup();
  }
});
