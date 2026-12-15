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
