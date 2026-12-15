import { afterEach, describe, expect, it } from "vitest";
import { createRoot, createSignal, sharedConfig } from "solid-js";
import { $REFRESH, setSignalIdentities, signalName } from "@solidjs/signals";
import { createHydrationEndTracker, createHydrationSettled } from "../src/index.js";

// Solid's deferred hydration (server components) names every plain signal created under an
// id-bearing owner `<owner id>~<n>`, counting per owner. The server stubs of client-only
// primitives create no signals, so the helpers mustn't either, or every later signal in the
// component gets a different name on the client than on the server.
describe("hydration helpers and plain-signal identities", () => {
  const original = sharedConfig.isHydrationInProgress;
  afterEach(() => {
    setSignalIdentities(false);
    sharedConfig.isHydrationInProgress = original;
  });

  it("allocate no named signal in the caller's owner", () => {
    setSignalIdentities(true);
    sharedConfig.isHydrationInProgress = () => true;
    const name = createRoot(
      dispose => {
        createHydrationSettled();
        createHydrationEndTracker()();
        const [count] = createSignal(0);
        const n = signalName((count as any)[$REFRESH]);
        dispose();
        return n;
      },
      { id: "t" },
    );
    expect(name).toBe("t~0");
  });
});

// Outside hydration the tracker must do nothing. Otherwise its end callback runs in the next
// microtask and re-runs the reader that just tracked it, which registers again, without end.
describe("createHydrationEndTracker outside hydration", () => {
  it("doesn't re-run a reader that calls it", async () => {
    const { createMemo, flush } = await import("solid-js");
    let runs = 0;
    let dispose!: () => void;
    const read = createRoot(d => {
      dispose = d;
      const track = createHydrationEndTracker();
      return createMemo(() => {
        if (++runs < 4) track();
        return runs;
      });
    });
    try {
      read();
      for (let i = 0; i < 5; i++) {
        await Promise.resolve();
        flush();
      }
      read();
      expect(runs).toBe(1);
    } finally {
      dispose();
    }
  });
});
