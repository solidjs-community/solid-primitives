import { afterEach, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import { expectInvariant, runReaderScenario } from "../../../scripts/test-utils/reader-scenario.ts";
import { renderHydrationRoundTrip } from "../../../scripts/test-utils/hydration-harness.ts";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";

// Key state read by an interactive shell and by two streamed boundaries, against a real, staged
// stream (scripts/test-utils/reader-scenario.ts). See #1199.

const press = (type: "keydown" | "keyup") => {
  window.dispatchEvent(new KeyboardEvent(type, { key: "Alt", cancelable: true }));
  flush();
};
afterEach(() => press("keyup"));

describe("keyboard hydration value invariant (staged stream)", () => {
  it.each([true, false])(
    "useCurrentlyHeldKey holds it natively via its per-consumer view (setup read: %s)",
    async setupRead => {
      const report = await runReaderScenario(
        {
          module: `import { useCurrentlyHeldKey } from "@solid-primitives/keyboard";`,
          setup: `const make = () => {
    const key = useCurrentlyHeldKey();
    return () => key() === "ALT";
  };
  const read = make();
  const makeLateRead = make;`,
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

  it.each([true, false])(
    "useKeyDownList holds the invariant via its per-consumer view (setup read: %s)",
    async setupRead => {
      const report = await runReaderScenario(
        {
          module: `import { useKeyDownList } from "@solid-primitives/keyboard";`,
          setup: `const make = () => {
    const keys = useKeyDownList();
    return () => keys().join(",");
  };
  const read = make();
  const makeLateRead = make;`,
          setupRead,
          makeLive: () => press("keydown"),
        },
        import.meta.dirname,
      );
      await expectInvariant(report, { server: "", live: "ALT" });
    },
  );

  it.each([true, false])(
    "useKeyDownSequence holds the invariant via its per-consumer view (setup read: %s)",
    async setupRead => {
      const report = await runReaderScenario(
        {
          module: `import { useKeyDownSequence } from "@solid-primitives/keyboard";`,
          setup: `const make = () => {
    const seq = useKeyDownSequence();
    return () => seq().map(s => s.join("+")).join("|");
  };
  const read = make();
  const makeLateRead = make;`,
          setupRead,
          makeLive: () => press("keydown"),
        },
        import.meta.dirname,
      );
      await expectInvariant(report, { server: "", live: "ALT" });
    },
  );

  // Multi-island hydration: Island 1 hydrates, user holds Alt (so the shared keyboard singleton is
  // live), then Island 2 hydrates separately — Island 2 must still claim the server's `null`/`false`
  // during its own hydration pass and switch to live on settle without disturbing Island 1.
  it("multi-island hydration: a second island hydrates cleanly while a key is already held", async () => {
    const islandSource = `import { untrack } from "solid-js";
import { createKeyHold, useCurrentlyHeldKey } from "@solid-primitives/keyboard";
export default function App() {
  const key = useCurrentlyHeldKey();
  const held = createKeyHold("Alt");
  (globalThis as any).__islandHydrating = [untrack(key), untrack(held)];
  return (
    <div>
      <b id="key">{String(key())}</b>
      <i id="held">{String(held())}</i>
      <p id="sib" ref={el => (el.dataset.hydrated = "yes")}>after</p>
    </div>
  );
}`;
    const island1 = await renderHydrationRoundTrip(islandSource, import.meta.dirname);
    let island2: Awaited<ReturnType<typeof renderHydrationRoundTrip>> | undefined;
    try {
      expect(island1.consoleMessages).toEqual([]);
      expect(island1.container.querySelector("#key")!.textContent).toBe("null");
      expect(island1.container.querySelector("#held")!.textContent).toBe("false");

      press("keydown");
      expect(island1.container.querySelector("#key")!.textContent).toBe("ALT");
      expect(island1.container.querySelector("#held")!.textContent).toBe("true");

      island2 = await renderHydrationRoundTrip(islandSource, import.meta.dirname);
      expect(island2.consoleMessages).toEqual([]);
      expect((globalThis as any).__islandHydrating).toEqual([null, false]);
      expect(island2.container.querySelector<HTMLElement>("#sib")!.dataset.hydrated).toBe("yes");
      flush();
      expect(island2.container.querySelector("#key")!.textContent).toBe("ALT");
      expect(island2.container.querySelector("#held")!.textContent).toBe("true");
      // Island 1 remains undisturbed and reactive.
      expect(island1.container.querySelector("#key")!.textContent).toBe("ALT");
      press("keyup");
      expect(island1.container.querySelector("#key")!.textContent).toBe("null");
      expect(island2.container.querySelector("#key")!.textContent).toBe("null");
    } finally {
      delete (globalThis as any).__islandHydrating;
      island2?.cleanup();
      island1.cleanup();
    }
  });

  it("dynamically mounted useCurrentlyHeldKey sees a held key immediately while a boundary is still pending", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, createSignal, isHydrating, Loading, Show, untrack } from "solid-js";
import { useCurrentlyHeldKey } from "@solid-primitives/keyboard";
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
function Dynamic() {
  const key = useCurrentlyHeldKey();
  g.__dynSetup = [isHydrating(), untrack(key)];
  return <b id="dyn">{String(key())}</b>;
}
export default function App() {
  const shellKey = useCurrentlyHeldKey();
  const [open, setOpen] = createSignal(false);
  const slow = createMemo(async () => wait(200, "S"));
  return (
    <div>
      <i id="shell">{String(shellKey())}</i>
      <button id="open" onClick={() => setOpen(true)}>open</button>
      <Show when={open()}><Dynamic /></Show>
      <Loading fallback={<i>slow…</i>}><span id="slow">{slow()}</span></Loading>
    </div>
  );
}`,
      import.meta.dirname,
    );
    await stream.hydrateShell();
    const g = globalThis as any;
    try {
      press("keydown");
      expect(stream.pending()).toBe(1);
      (stream.container.querySelector("#open") as HTMLButtonElement).click();
      flush();
      expect(g.__dynSetup).toEqual([false, "ALT"]);
      expect(stream.container.querySelector("#dyn")!.textContent).toBe("ALT");
      await stream.deliver();
      expect(stream.container.querySelector("#slow")!.textContent).toBe("S");
      expect(stream.consoleMessages).toEqual([]);
    } finally {
      delete g.__dynSetup;
      stream.cleanup();
    }
  });
});
