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

  // A key pressed after hydration started reaches claiming readers as Solid's snapshot of the
  // server-time state, then replays to them; the interactive shell sees it at once.
  it("createKeyHold holds it", async () => {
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
    await expectInvariant(report, { server: "false", live: "true" });
  });

  // An untracked read in a late boundary's component body makes Solid discard the claimed DOM
  // and render the boundary again (right values, no warning). The per-consumer view above
  // avoids it (#1199).
  it("pinned: createKeyHold with an untracked setup read re-renders the late boundary", async () => {
    const report = await runReaderScenario(
      {
        module: `import { createKeyHold } from "@solid-primitives/keyboard";`,
        setup: `const held = createKeyHold("Alt");
  const read = held;
  const makeLateRead = () => held;`,
        makeLive: () => press("keydown"),
      },
      import.meta.dirname,
    );
    expect(report.consoleMessages).toEqual([]);
    expect(report.shell.textWhilePending).toBe("true");
    for (const name of ["a", "b"] as const) {
      expect(report[name].reads[0]).toEqual([true, "false"]);
      expect(report[name].reusedServerNode).toBe(false);
      expect(report[name].textAfterResume).toBe("true");
    }
  });
});
