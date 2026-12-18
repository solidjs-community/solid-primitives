import { describe, expect, it } from "vitest";
import { createRoot } from "solid-js";
import { keyArray } from "../src/index.js";

describe("keyArray on the server", () => {
  it("maps every item with its index", () =>
    createRoot(dispose => {
      const mapped = keyArray(
        () => ["a", "b"],
        v => v,
        (v, i) => `${i()}:${v()}`,
      );
      expect(mapped()).toEqual(["0:a", "1:b"]);
      dispose();
    }));

  it("returns the fallback for an empty or missing list", () =>
    createRoot(dispose => {
      const empty = keyArray(
        () => [] as string[],
        v => v,
        v => v(),
        { fallback: () => "empty" },
      );
      const missing = keyArray(
        () => undefined,
        v => v,
        v => v(),
      );
      expect(empty()).toEqual(["empty"]);
      expect(missing()).toEqual([]);
      dispose();
    }));
});
