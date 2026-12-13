import { describe, expect, it } from "vitest";
import { createRoot } from "solid-js";
import { createReactiveMap, createReactiveSet } from "../src/index.js";

describe("collections on the server", () => {
  it("read and write static collections without tracking nodes", () => {
    const map = createReactiveMap([["a", 1]]);
    map.set("b", 2);
    expect(map.get("b")).toBe(2);
    expect(map.size).toBe(2);
    expect([...map.keys()]).toEqual(["a", "b"]);
    expect(map.delete("a")).toBe(true);
    expect(map.has("a")).toBe(false);

    const set = createReactiveSet([1]);
    set.add(2);
    expect([...set]).toEqual([1, 2]);
    expect(set.size).toBe(2);
  });

  it("compute synchronously inside an owner", () => {
    createRoot(dispose => {
      const set = createReactiveSet(() => new Set(["x"]));
      expect(set.has("x")).toBe(true);
      expect(set.size).toBe(1);
      dispose();
    });
  });
});
