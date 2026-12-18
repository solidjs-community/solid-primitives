import { describe, expect, it } from "vitest";
import { affects, createRoot, flush, refresh } from "solid-js";
import { createNetworkInformation } from "../src/index.js";

// createNetworkInformation returns its signals, not getters around them, so source operations
// keep working on them (INVALID_AFFECTS_TARGET / INVALID_REFRESH_TARGET otherwise).
describe("createNetworkInformation sources", () => {
  it.each(["affects", "refresh"])("supports %s() on the online signal", async op => {
    let dispose!: () => void;
    const network = createRoot(d => ((dispose = d), createNetworkInformation()));
    try {
      if (op === "affects") expect(() => affects(network.online)).not.toThrow();
      else expect(await refresh(network.online)).toBe(network.online());
    } finally {
      flush();
      dispose();
    }
  });
});
