import { describe, expect, it } from "vitest";
import { createSignal, flush } from "solid-js";
import { createReactiveMap, createReactiveSet } from "../src/index.js";
import { observe, root } from "./helpers.js";

describe("createReactiveMap", () => {
  it("behaves like a native Map", () => {
    const map = createReactiveMap<unknown, string>([
      [1, "a"],
      [NaN, "nan"],
    ]);
    expect(map).toBeInstanceOf(Map);
    map.set(-0, "zero").set("1", "b");
    flush();
    expect(map.size).toBe(4);
    expect(map.get(NaN)).toBe("nan");
    expect(map.get(0)).toBe("zero");
    expect([...map.keys()]).toEqual([1, NaN, 0, "1"]);
    expect(Object.is([...map.keys()][2], 0)).toBe(true);
    expect([...map.values()]).toEqual(["a", "nan", "zero", "b"]);
    expect([...map]).toEqual([...new Map(map)]);
    const seen: unknown[] = [];
    map.forEach(function (this: unknown, value, key, self) {
      seen.push([key, value, self === map, this]);
    }, "ctx");
    expect(seen[0]).toEqual([1, "a", true, "ctx"]);
    expect(map.delete(1)).toBe(true);
    expect(map.delete(1)).toBe(false);
    map.clear();
    flush();
    expect(map.size).toBe(0);
  });

  it("routes getOrInsert and getOrInsertComputed through the reactive state", () => {
    const map = createReactiveMap([["a", 1]]);
    const size = observe(() => map.size);
    expect(map.getOrInsert("a", 9)).toBe(1);
    expect(map.getOrInsert("b", 2)).toBe(2);
    expect(map.getOrInsert("b", 9)).toBe(2);
    let calls = 0;
    const compute = (key: string) => (calls++, key.length * 10);
    expect(map.getOrInsertComputed("cc", compute)).toBe(20);
    expect(map.getOrInsertComputed("a", compute)).toBe(1);
    expect(calls).toBe(1);
    flush();
    expect([...map]).toEqual([
      ["a", 1],
      ["b", 2],
      ["cc", 20],
    ]);
    expect(size.values).toEqual([1, 3]);
  });

  it("matches native getOrInsertComputed for -0 keys and callback writes", () => {
    const map = createReactiveMap<number | string, number>();
    expect(map.getOrInsertComputed(-0, key => 1 / (key as number))).toBe(Infinity);
    expect(
      map.getOrInsertComputed("a", () => {
        map.set("b", 2);
        return 1;
      }),
    ).toBe(1);
    flush();
    expect([...map]).toEqual([
      [0, Infinity],
      ["b", 2],
      ["a", 1],
    ]);
    expect(Object.is([...map.keys()][0], 0)).toBe(true);
  });

  it("batches writes like any Solid signal", () => {
    const map = createReactiveMap([["a", 1]]);
    map.set("a", 2);
    expect(map.get("a")).toBe(1);
    flush();
    expect(map.get("a")).toBe(2);
  });

  it("reports delete() against pending writes", () => {
    const map = createReactiveMap<string, number>();
    map.set("a", 1);
    expect(map.delete("a")).toBe(true);
    expect(map.delete("a")).toBe(false);
    flush();
    expect(map.has("a")).toBe(false);
  });

  it("tracks presence, values, size and keys independently", () => {
    const map = createReactiveMap<string, number | undefined>([["a", 1]]);
    const has = observe(() => map.has("a"));
    const value = observe(() => map.get("a"));
    const other = observe(() => map.get("b"));
    const size = observe(() => map.size);
    const keys = observe(() => [...map.keys()]);
    const values = observe(() => [...map.values()]);

    map.set("a", 2);
    flush();
    expect([has.runs, value.runs, other.runs, size.runs, keys.runs, values.runs]).toEqual([
      1, 2, 1, 1, 1, 2,
    ]);

    // Absent and present-undefined read the same value.
    map.set("b", undefined);
    flush();
    expect(other.runs).toBe(1);
    expect(size.values).toEqual([1, 2]);
    expect(keys.values.at(-1)).toEqual(["a", "b"]);

    map.delete("a");
    flush();
    expect(has.values).toEqual([true, false]);
    expect(value.values).toEqual([1, 2, undefined]);
  });

  it("ignores writes that change nothing", () => {
    const map = createReactiveMap([["a", NaN]]);
    const values = observe(() => [...map.values()]);
    map.set("a", NaN);
    map.delete("missing");
    flush();
    expect(values.runs).toBe(1);
  });

  it("does not treat promise values as async", () => {
    const promise = new Promise<number>(() => {});
    const map = createReactiveMap([["p", promise]]);
    // Boxed here too: an effect returning a promise would itself become async.
    const value = observe(() => ({ value: map.get("p") }));
    expect(value.values[0]!.value).toBe(promise);
  });

  it("iterates a snapshot", () => {
    const map = createReactiveMap([
      ["a", 1],
      ["b", 2],
    ]);
    const entries = map.entries();
    const keys = map.keys();
    map.set("c", 3);
    map.delete("a");
    flush();
    expect([...entries]).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
    expect([...keys]).toEqual(["a", "b"]);
  });

  it("shares one tracked node per key and releases it", () => {
    // Count lookups on the underlying map: one per change means one shared node.
    let lookups = 0;
    class CountingMap extends Map<string, number> {
      override get(key: string): number | undefined {
        lookups++;
        return super.get(key);
      }
    }
    const [value, setValue] = createSignal(1);
    const map = root(() => createReactiveMap(() => new CountingMap([["a", value()]])));
    const first = observe(() => map.get("a"));
    const second = observe(() => map.get("a"));
    lookups = 0;
    setValue(2);
    flush();
    expect(lookups).toBe(1);
    expect([first.values, second.values]).toEqual([
      [1, 2],
      [1, 2],
    ]);
    first.dispose();
    lookups = 0;
    setValue(3);
    flush();
    expect(lookups).toBe(1);
    expect(second.values).toEqual([1, 2, 3]);
    // Once the last reader is gone, the node is released and stops looking up.
    second.dispose();
    lookups = 0;
    setValue(4);
    flush();
    expect(lookups).toBe(0);
    const third = observe(() => map.get("a"));
    setValue(5);
    flush();
    expect(third.values).toEqual([4, 5]);
  });
});

describe("createReactiveSet", () => {
  it("behaves like a native Set", () => {
    const set = createReactiveSet([1, 2, NaN]);
    expect(set).toBeInstanceOf(Set);
    set.add(-0).add(2);
    flush();
    expect([...set]).toEqual([1, 2, NaN, 0]);
    expect(set.has(0)).toBe(true);
    expect([...set.entries()][0]).toEqual([1, 1]);
    expect([...set.keys()]).toEqual([...set.values()]);
    expect(set.union(new Set([5]))).toEqual(new Set([1, 2, NaN, 0, 5]));
    expect(set.intersection(new Set([2, 9]))).toEqual(new Set([2]));
    expect(set.difference(new Set([1]))).toEqual(new Set([2, NaN, 0]));
    expect(set.symmetricDifference(new Set([1, 9]))).toEqual(new Set([2, NaN, 0, 9]));
    expect(set.isSubsetOf(new Set([1, 2, NaN, 0, 3]))).toBe(true);
    expect(set.isSupersetOf(new Set([1]))).toBe(true);
    expect(set.isDisjointFrom(new Set([7]))).toBe(true);
    // A reactive set works as the argument of native algebra too.
    expect(new Set([1, 7]).intersection(set)).toEqual(new Set([1]));
    expect(set.delete(1)).toBe(true);
    expect(set.delete(1)).toBe(false);
    set.clear();
    flush();
    expect(set.size).toBe(0);
  });

  it("tracks membership and size independently", () => {
    const set = createReactiveSet(["a"]);
    const a = observe(() => set.has("a"));
    const b = observe(() => set.has("b"));
    const size = observe(() => set.size);
    const all = observe(() => [...set]);
    set.add("b");
    flush();
    expect([a.runs, b.runs, size.runs, all.runs]).toEqual([1, 2, 2, 2]);
    set.add("b");
    flush();
    expect([a.runs, b.runs, size.runs, all.runs]).toEqual([1, 2, 2, 2]);
  });

  it("iterates a snapshot and tracks the whole set when iterating", () => {
    const set = createReactiveSet(["a", "b"]);
    const values = set.values();
    const entries = set.entries();
    const forEach = observe(() => {
      const seen: string[] = [];
      set.forEach(value => seen.push(value));
      return seen;
    });
    const keys = observe(() => [...set.keys()]);
    const union = observe(() => [...set.union(new Set(["z"]))]);
    const subset = observe(() => set.isSubsetOf(new Set(["a", "b", "c"])));
    const a = observe(() => set.has("a"));
    set.add("c");
    set.delete("b");
    flush();
    expect([...values]).toEqual(["a", "b"]);
    expect([...entries]).toEqual([
      ["a", "a"],
      ["b", "b"],
    ]);
    expect(forEach.values).toEqual([
      ["a", "b"],
      ["a", "c"],
    ]);
    expect(keys.values.at(-1)).toEqual(["a", "c"]);
    expect(union.values.at(-1)).toEqual(["a", "c", "z"]);
    expect(subset.runs).toBe(2);
    expect(a.runs).toBe(1);
  });
});
