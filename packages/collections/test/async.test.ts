import { describe, expect, it } from "vitest";
import { action, createRoot, createSignal, flush, isPending, refresh } from "solid-js";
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

  it("commit a mutated draft when the compute returns nothing", () => {
    const [items, setItems] = createSignal(["a", "b"]);
    const set = root(() =>
      createReactiveSet<string>(draft => {
        draft.clear();
        for (const item of items()) draft.add(item);
      }),
    );
    const a = observe(() => set.has("a"));
    const c = observe(() => set.has("c"));
    const all = observe(() => [...set]);
    setItems(["a", "c"]);
    flush();
    expect(all.values).toEqual([
      ["a", "b"],
      ["a", "c"],
    ]);
    expect(a.runs).toBe(1);
    expect(c.values).toEqual([false, true]);
  });

  it("pass the current draft even when the first parameter has a default", () => {
    const [n, setN] = createSignal(1);
    const map = root(() =>
      createReactiveMap<number, number>((draft = new Map<number, number>()) => {
        draft.set(n(), n());
      }),
    );
    const set = root(() =>
      createReactiveSet<number>((draft = new Set<number>()) => {
        draft.add(n());
      }),
    );
    expect([...map]).toEqual([[1, 1]]);
    expect([...set]).toEqual([1]);
    setN(2);
    flush();
    expect([...map]).toEqual([
      [1, 1],
      [2, 2],
    ]);
    expect([...set]).toEqual([1, 2]);
  });

  it("start the draft from the current contents", () => {
    const [n, setN] = createSignal(1);
    const map = root(() =>
      createReactiveMap<number, number>(draft => {
        draft.set(n(), n());
      }),
    );
    map.set(0, 0);
    flush();
    setN(2);
    flush();
    expect([...map.keys()]).toEqual([1, 0, 2]);
  });

  it("keep the committed collection untouched while a transition holds it", async () => {
    const [n, setN] = createSignal(0);
    const set = root(() =>
      createReactiveSet<number>(draft => {
        draft.add(n());
      }),
    );
    observe(() => [...set]);
    const gate = deferred<void>();
    const held = action(function* () {
      yield gate.promise;
    })();
    setN(1);
    flush();
    expect(set.has(1)).toBe(false);
    gate.resolve();
    await held;
    await settle();
    expect([...set]).toEqual([0, 1]);
  });

  it("commit the draft when an async compute resolves to nothing", async () => {
    const set = root(() =>
      createReactiveSet<string>(async draft => {
        await Promise.resolve();
        draft.add("loaded");
      }),
    );
    const all = observe(() => [...set]);
    await settle();
    expect(all.values.at(-1)).toEqual(["loaded"]);
  });

  it("follow async iterables that yield their draft", async () => {
    const gate = deferred<void>();
    const map = root(() =>
      createReactiveMap<string, number>(async function* (draft) {
        yield draft.set("a", 1);
        await gate.promise;
        yield draft.set("b", 2);
      }),
    );
    const size = observe(() => map.size);
    await settle();
    gate.resolve();
    await settle();
    expect(size.values).toEqual([1, 2]);
  });

  it("hide draft mutations made after a yield until the next yield", async () => {
    const gate = deferred<void>();
    const set = root(() =>
      createReactiveSet<string>(async function* (draft) {
        yield draft.add("a");
        draft.add("b");
        await gate.promise;
        yield draft;
      }),
    );
    const b = observe(() => set.has("b"));
    await settle();
    // Untracked reads, and a tracked reader of a key nobody observed yet,
    // must agree with existing readers.
    expect(set.has("b")).toBe(false);
    expect([...set]).toEqual(["a"]);
    expect(observe(() => set.size).values).toEqual([1]);
    gate.resolve();
    await settle();
    expect(b.values).toEqual([false, true]);
    expect([...set]).toEqual(["a", "b"]);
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

  it("discard writes when the compute returns a replacement", () => {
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

  it("start the first draft from loadingValue, like a store seed", async () => {
    const seeded = root(() =>
      createReactiveMap<string, number>(
        async draft => {
          await Promise.resolve();
          draft.set("b", 2);
        },
        { loadingValue: new Map([["a", -1]]) },
      ),
    );
    const unseeded = root(() =>
      createReactiveSet<string>(async draft => {
        await Promise.resolve();
        draft.add("b");
      }),
    );
    await settle();
    expect([...seeded]).toEqual([
      ["a", -1],
      ["b", 2],
    ]);
    expect([...unseeded]).toEqual(["b"]);
  });

  it("replace writes made while an async compute is in flight", async () => {
    const gates = [deferred<void>(), deferred<void>()];
    const [run, setRun] = createSignal(0);
    const map = root(() =>
      createReactiveMap<string, number>(async draft => {
        const i = run();
        await gates[i]!.promise;
        draft.set("run", i);
      }),
    );
    const all = observe(() => [...map]);
    gates[0]!.resolve();
    await settle();
    setRun(1);
    flush();
    map.set("local", 1);
    flush();
    expect(map.has("local")).toBe(false);
    gates[1]!.resolve();
    await settle();
    expect(all.values.at(-1)).toEqual([["run", 1]]);
  });

  it("close a generator when its compute reruns or is disposed", async () => {
    const gates = [deferred<void>(), deferred<void>()];
    const [run, setRun] = createSignal(0);
    const closed: number[] = [];
    let dispose!: () => void;
    const map = createRoot(disposeRoot => {
      dispose = disposeRoot;
      return createReactiveMap<string, number>(async function* (draft) {
        const i = run();
        try {
          yield draft.set("run", i);
          await gates[i]!.promise;
          yield draft.set("late", i);
        } finally {
          closed.push(i);
        }
      });
    });
    const value = observe(() => map.get("run"));
    await settle();
    expect(value.values).toEqual([0]);
    setRun(1);
    flush();
    await settle();
    expect(value.values).toEqual([0, 1]);
    // The superseded generator is waiting on its gate: it closes once released,
    // and its late yield is not committed.
    gates[0]!.resolve();
    await settle();
    expect(closed).toEqual([0]);
    expect(map.has("late")).toBe(false);
    value.dispose();
    dispose();
    gates[1]!.resolve();
    await settle();
    expect(closed).toEqual([0, 1]);
  });

  it("keep a collection empty after a no-op write before its first value", async () => {
    const gate = deferred<Map<string, number>>();
    const map = root(() => createReactiveMap(() => gate.promise));
    expect(map.delete("x")).toBe(false);
    flush();
    expect(map.has("x")).toBe(false);
    expect(map.size).toBe(0);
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

  it("show guesses during an action and settle to the refreshed source", async () => {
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
    // The source answers differently from the guess, so the source must win.
    gates[1]!.resolve(9);
    await done;
    await settle();
    expect(value.values).toEqual([1, 8, 9]);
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

  it("merge concurrent actions on one set and settle them together", async () => {
    const saving = root(() => createReactiveSet(() => new Set<string>(), { optimistic: true }));
    const all = observe(() => [...saving]);
    const gates = [deferred<void>(), deferred<void>()];
    const save = action(function* (id: string, i: number) {
      saving.add(id);
      yield gates[i]!.promise;
    });
    save("a", 0);
    save("b", 1);
    flush();
    expect([...saving]).toEqual(["a", "b"]);
    gates[0]!.resolve();
    await settle();
    expect([...saving]).toEqual(["a", "b"]);
    gates[1]!.resolve();
    await settle();
    expect([...saving]).toEqual([]);
    expect(all.values).toEqual([[], ["a", "b"], []]);
  });

  it("roll a set guess back when the action fails", async () => {
    const gate = deferred<Set<string>>();
    const set = root(() => createReactiveSet<string>(() => gate.promise, { optimistic: true }));
    const has = observe(() => set.has("b"));
    gate.resolve(new Set(["a"]));
    await settle();
    const save = deferred<void>();
    const done = action(function* () {
      set.add("b");
      yield save.promise;
    })().catch(() => {});
    flush();
    expect([...set]).toEqual(["a", "b"]);
    save.reject(new Error("rejected"));
    await done;
    await settle();
    expect([...set]).toEqual(["a"]);
    expect(has.values).toEqual([false, true, false]);
  });
});
