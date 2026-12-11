import { describe, expect, it } from "vitest";
import { action, createSignal, flush, isPending, refresh } from "solid-js";
import { createReactiveMap, createReactiveSet } from "../src/index.js";
import { deferred, observe, root, settle } from "./helpers.js";

describe("computed collections", () => {
  it("recompute when dependencies change", () => {
    const [n, setN] = createSignal(1);
    const set = root(() =>
      createReactiveSet(() => new Set(Array.from({ length: n() }, (_, i) => i))),
    );
    const size = observe(() => set.size);
    const zero = observe(() => set.has(0));
    setN(3);
    flush();
    expect(size.values).toEqual([1, 3]);
    expect(zero.runs).toBe(1);
  });

  it("resolve promises, show loadingValue meanwhile, and pass prev", async () => {
    const gates = [deferred<number>(), deferred<number>()];
    const [run, setRun] = createSignal(0);
    const prevs: unknown[] = [];
    const map = root(() =>
      createReactiveMap<string, number>(
        async prev => {
          prevs.push(prev && [...prev]);
          const i = run();
          return new Map([["a", await gates[i]!.promise]]);
        },
        { loadingValue: new Map([["a", -1]]) },
      ),
    );
    const value = observe(() => map.get("a"));
    expect(value.values).toEqual([-1]);
    gates[0]!.resolve(1);
    await settle();
    expect(value.values).toEqual([-1, 1]);
    setRun(1);
    flush();
    expect(isPending(() => map.get("a"))).toBe(true);
    gates[1]!.resolve(2);
    await settle();
    expect(value.values).toEqual([-1, 1, 2]);
    expect(prevs.at(-1)).toEqual([["a", 1]]);
  });

  it("refresh(collection) reruns the compute", async () => {
    let calls = 0;
    const set = root(() => createReactiveSet(async () => new Set([++calls])));
    const all = observe(() => [...set]);
    await settle();
    refresh(set);
    await settle();
    expect(all.values).toEqual([[1], [2]]);
  });

  it("follow async iterables", async () => {
    const gate = deferred<void>();
    const map = root(() =>
      createReactiveMap(async function* () {
        let acc = new Map<string, number>();
        acc = new Map(acc).set("a", 1);
        yield acc;
        await gate.promise;
        yield new Map(acc).set("b", 2);
      }),
    );
    const size = observe(() => map.size);
    const a = observe(() => map.get("a"));
    await settle();
    expect(size.values).toEqual([1]);
    const runs = a.runs;
    gate.resolve();
    await settle();
    expect(size.values).toEqual([1, 2]);
    expect(a.runs).toBe(runs);
  });

  it("follow an async iterable that mutates and re-yields one collection", async () => {
    const gate = deferred<void>();
    const set = root(() =>
      createReactiveSet(async function* () {
        const current = new Set<string>();
        current.add("a");
        yield current;
        await gate.promise;
        current.add("b");
        yield current;
      }),
    );
    const a = observe(() => set.has("a"));
    const b = observe(() => set.has("b"));
    const size = observe(() => set.size);
    await settle();
    const iterator = set.values();
    const runs = a.runs;
    gate.resolve();
    await settle();
    expect(size.values).toEqual([1, 2]);
    expect(b.values).toEqual([false, true]);
    expect(a.runs).toBe(runs);
    // Iterators stay snapshots even though the yielded set was mutated in place.
    expect([...iterator]).toEqual(["a"]);
  });

  it("accept prev mutated in place", () => {
    const [n, setN] = createSignal(1);
    const map = root(() =>
      createReactiveMap<number, number>(prev =>
        ((prev as Map<number, number>) ?? new Map()).set(n(), n()),
      ),
    );
    const size = observe(() => map.size);
    const two = observe(() => map.get(2));
    setN(2);
    flush();
    expect(size.values).toEqual([1, 2]);
    expect(two.values).toEqual([undefined, 2]);
  });

  it("surface compute errors to readers", async () => {
    const map = root(() =>
      createReactiveMap(async (): Promise<Map<string, number>> => {
        throw new Error("boom");
      }),
    );
    await settle();
    expect(() => map.get("a")).toThrow("boom");
  });

  it("keep writes until the next compute", () => {
    const [n, setN] = createSignal(1);
    const map = root(() => createReactiveMap(() => new Map([["n", n()]])));
    const value = observe(() => map.get("n"));
    map.set("n", 10);
    flush();
    expect(value.values).toEqual([1, 10]);
    setN(2);
    flush();
    expect(value.values).toEqual([1, 10, 2]);
  });

  it("treat a collection as empty when written before its first value", async () => {
    const gate = deferred<Map<string, number>>();
    const map = root(() => createReactiveMap(() => gate.promise));
    expect(map.delete("x")).toBe(false);
    map.set("a", 1);
    flush();
    expect(map.get("a")).toBe(1);
    gate.resolve(new Map([["b", 2]]));
    await settle();
    expect([...map]).toEqual([["b", 2]]);
  });
});

describe("optimistic collections", () => {
  function optimisticMap() {
    const gates = [deferred<number>(), deferred<number>(), deferred<number>()];
    let run = 0;
    const map = root(() =>
      createReactiveMap<string, number>(async () => new Map([["a", await gates[run++]!.promise]]), {
        optimistic: true,
      }),
    );
    return { map, gates };
  }

  it("show guesses during an action and keep what the refreshed source confirms", async () => {
    const { map, gates } = optimisticMap();
    const value = observe(() => map.get("a"));
    gates[0]!.resolve(1);
    await settle();
    const save = deferred<void>();
    const rename = action(function* () {
      map.set("a", 8);
      yield save.promise;
      refresh(map);
    });
    const done = rename();
    flush();
    expect(map.get("a")).toBe(8);
    save.resolve();
    await settle();
    gates[1]!.resolve(8);
    await done;
    await settle();
    expect(value.values).toEqual([1, 8]);
  });

  it("roll guesses back when the action fails", async () => {
    const { map, gates } = optimisticMap();
    const value = observe(() => map.get("a"));
    gates[0]!.resolve(1);
    await settle();
    const save = deferred<void>();
    const done = action(function* () {
      map.set("a", 5);
      yield save.promise;
    })().catch(() => {});
    flush();
    expect(map.get("a")).toBe(5);
    save.reject(new Error("rejected"));
    await done;
    await settle();
    expect(value.values).toEqual([1, 5, 1]);
  });

  it("drop writes outside an action while idle", async () => {
    const { map, gates } = optimisticMap();
    observe(() => map.get("a"));
    gates[0]!.resolve(1);
    await settle();
    map.set("a", 2);
    flush();
    expect(map.get("a")).toBe(1);
  });

  it("show writes outside an action until an in-flight compute settles", async () => {
    const { map, gates } = optimisticMap();
    observe(() => map.get("a"));
    gates[0]!.resolve(1);
    await settle();
    refresh(map);
    map.set("a", 2);
    flush();
    expect(map.get("a")).toBe(2);
    gates[1]!.resolve(3);
    await settle();
    expect(map.get("a")).toBe(3);
  });
});
