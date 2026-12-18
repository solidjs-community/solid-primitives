import { describe, expect, it } from "vitest";
import { createRoot, refresh } from "solid-js";
import { createKeyHold } from "../src/index.js";

// The returned accessor gates hydration reads but must stay a refresh target, like the memo
// `createKeyHold` returned before the gate (INVALID_REFRESH_TARGET otherwise).
describe("createKeyHold refresh", () => {
  it("accepts the returned accessor as a refresh target", () => {
    let dispose!: () => void;
    const held = createRoot(d => ((dispose = d), createKeyHold("Alt")));
    try {
      expect(() => refresh(held)).not.toThrow();
    } finally {
      dispose();
    }
  });
});
