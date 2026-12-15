import { afterEach, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import { expectInvariant, runReaderScenario } from "../../../scripts/test-utils/reader-scenario.ts";

// Key state read by an interactive shell and by two streamed boundaries, against a real, staged
// stream (scripts/test-utils/reader-scenario.ts). See #1199.

const press = (type: "keydown" | "keyup") => {
  window.dispatchEvent(new KeyboardEvent(type, { key: "Alt", cancelable: true }));
  flush();
};
afterEach(() => press("keyup"));

describe("keyboard hydration value invariant (staged stream)", () => {
  it.each([true, false])(
    "a per-consumer view over useCurrentlyHeldKey holds it (setup read: %s)",
    async setupRead => {
      const report = await runReaderScenario(
        {
          module: `import { createSignal, onSettled } from "solid-js";
import { isServer } from "@solidjs/web";
import { useCurrentlyHeldKey } from "@solid-primitives/keyboard";
function createHydrationView<T>(live: () => T, fallback: T): () => T {
  const [ready, setReady] = createSignal(!isServer && !isHydrating());
  onSettled(() => { setReady(true); });
  return () => (ready() ? live() : fallback);
}`,
          setup: `const key = useCurrentlyHeldKey();
  const live = () => key() === "ALT";
  const read = createHydrationView(live, false);
  const makeLateRead = () => createHydrationView(live, false);`,
          setupRead,
          makeLive: () => press("keydown"),
        },
        import.meta.dirname,
      );
      await expectInvariant(report, { server: "false", live: "true" });
    },
  );

  // #1199: the shipped gate waits for all of hydration, so the interactive shell misses the press
  // while a boundary is pending, and a boundary that finished hydrating stays stale until the
  // last one does. Pinned so the redesign flips it.
  it("pinned (#1199): createKeyHold serves `false` until all of hydration ends", async () => {
    const report = await runReaderScenario(
      {
        module: `import { createKeyHold } from "@solid-primitives/keyboard";`,
        setup: `const held = createKeyHold("Alt");
  const read = held;
  const makeLateRead = () => held;`,
        setupRead: false,
        makeLive: () => press("keydown"),
      },
      import.meta.dirname,
    );
    expect(report.consoleMessages).toEqual([]);
    expect(report.shell).toEqual({
      reusedServerNode: true,
      textWhilePending: "false",
      clickWhilePending: "false",
    });
    expect(report.a.reusedServerNode).toBe(true);
    expect(report.a.textAfterResume).toBe("false");
    expect(report.final).toEqual({ shell: "true", a: "true", b: "true", click: "true" });
  });
});
