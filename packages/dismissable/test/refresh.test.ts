import { describe, expect, it } from "vitest";
import { createRoot, refresh } from "solid-js";
import { createDismissableLayer } from "../src/index.js";

// `isTop` gates hydration reads but must stay a refresh target, like the memo it was before the
// gate (INVALID_REFRESH_TARGET otherwise).
describe("createDismissableLayer refresh", () => {
  it("accepts isTop as a refresh target", () => {
    let dispose!: () => void;
    const { isTop } = createRoot(
      d => ((dispose = d), createDismissableLayer({ ref: () => undefined, onDismiss: () => {} })),
    );
    try {
      expect(() => refresh(isTop)).not.toThrow();
    } finally {
      dispose();
    }
  });
});
