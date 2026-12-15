import { describe, expect, it } from "vitest";
import { flush } from "solid-js";
import { setSignalIdentities, signalName, setWriteHook } from "solid-js/internal";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";

// Deferred hydration names plain signals by position under their owner (CONTRIBUTING, rule 8).
// The signal created after `createWorkerQuery` must have the same name on both sides. Expected to
// fail for now: the memo's `ssrSource: "client"` form takes a name on the client only, which
// reproduces in Solid 2.0.5 without this library (`createMemo(fn, { ssrSource: "client",
// loadingValue })`). Reported by GabbeV on #1183; upstream: solidjs/solid#5430.
describe("createWorkerQuery and plain-signal identities", () => {
  it.fails("keeps the name of the next signal", async () => {
    let result: HydrationRoundTripResult | undefined;
    setSignalIdentities(true);
    try {
      result = await renderHydrationRoundTrip(
        `import { createWorkerQuery } from "@solid-primitives/workers";
import { createSignal } from "solid-js";
import { sharedConfig, beginEdgesRender, trackFillReads } from "solid-js/internal";
import { isServer } from "@solidjs/web";
export default function App() {
  const stop = beginEdgesRender();
  if (isServer) (sharedConfig as any).context.edges = true;
  createWorkerQuery(async () => 1);
  const [get, set] = createSignal(0);
  (globalThis as any).__changeShared = () => set(1);
  const name = isServer ? [...trackFillReads(get).reads][0] : "";
  stop();
  return <b>{name}</b>;
}`,
        import.meta.dirname,
      );
      expect(result.consoleMessages).toEqual([]);
      const serverName = result.container.querySelector("b")!.textContent;
      expect(serverName).toMatch(/~\d+$/);
      const writes: (string | undefined)[] = [];
      setWriteHook((n: unknown) => void writes.push(signalName(n as any)));
      (globalThis as any).__changeShared();
      flush();
      expect(writes).toEqual([serverName]);
    } finally {
      setWriteHook(null);
      setSignalIdentities(false);
      delete (globalThis as any).__changeShared;
      result?.cleanup();
    }
  });
});
