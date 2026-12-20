import {
  createEffect,
  createLoadingBoundary,
  createMemo,
  createRoot,
  createSignal,
  flush,
  createStore,
  onCleanup,
} from "solid-js";
import { update } from "@solid-primitives/utils/immutable";
import { describe, expect, test } from "vitest";
import { keyArray, MapEntries, SetValues } from "../src/index.js";
import { render } from "@solidjs/web";

const el1 = { id: 1, value: "bread" };
const el2 = { id: 2, value: "milk" };
const el3 = { id: 3, value: "honey" };
const el4 = { id: 4, value: "chips" };

describe("keyArray", () => {
  test("maps and returns all initial items", () =>
    createRoot(dispose => {
      const mapped = keyArray(
        () => [el1, el2, el3],
        v => v.id,
        v => ({ ...v(), key: v().id }),
      );
      expect(mapped().length).toBe(3);
      expect(mapped()[0]!.key).toBe(1);
      expect(mapped()[1]!.key).toBe(2);
      expect(mapped()[2]!.key).toBe(3);

      dispose();
    }));

  test("cloning list should have no effect", () => {
    // Signal created outside createRoot so writes don't throw SIGNAL_WRITE_IN_OWNED_SCOPE
    const [list, setList] = createSignal([el1, el2, el3]);
    const { mapped, dispose } = createRoot(d => ({
      mapped: keyArray(
        list,
        v => v.id,
        v => v().id,
      ),
      dispose: d,
    }));

    expect(mapped()).toEqual([1, 2, 3]);

    setList(p => p.slice());
    flush();
    expect(mapped()).toEqual([1, 2, 3]);

    dispose();
  });

  test("mapFn is reactive", () => {
    const [list, setList] = createSignal([el1, el2, el3]);
    const { mapped, dispose } = createRoot(d => ({
      mapped: createMemo(
        keyArray(
          list,
          v => v.id,
          // Use a getter so item.value reads the signal directly without needing effects
          v => ({
            get value() {
              return v().value;
            },
          }),
        ),
      ),
      dispose: d,
    }));

    expect(mapped()).toEqual([{ value: "bread" }, { value: "milk" }, { value: "honey" }]);

    setList(p => update(p, 0, "value", "bananas"));
    flush();
    expect(mapped()).toEqual([{ value: "bananas" }, { value: "milk" }, { value: "honey" }]);

    dispose();

    setList(p => update(p, 1, "value", "orange juice"));
    expect(mapped()).toEqual([{ value: "bananas" }, { value: "milk" }, { value: "honey" }]);
  });

  test("index is reactive", () => {
    const [list, setList] = createSignal([el1, el2, el3]);
    let changes = 0;
    let maprun = 0;

    const { rawMapped, dispose } = createRoot(d => {
      const rawMapped = keyArray(
        list,
        v => v.id,
        (v, i) => {
          maprun++;
          return {
            get i() {
              return i();
            },
            v: v().value,
          };
        },
      );
      // createMemo runs synchronously within flush — no deferred apply needed
      createMemo(
        () => {
          rawMapped();
          changes++;
        },
        undefined,
        { equals: false },
      );
      return { rawMapped, dispose: d };
    });

    expect(rawMapped()).toEqual([
      { i: 0, v: "bread" },
      { i: 1, v: "milk" },
      { i: 2, v: "honey" },
    ]);
    expect(changes).toBe(1);
    expect(maprun).toBe(3);

    setList([el1, el3, el2]);
    flush();
    expect(rawMapped()).toEqual([
      { i: 0, v: "bread" },
      { i: 1, v: "honey" },
      { i: 2, v: "milk" },
    ]);
    expect(changes).toBe(2);
    expect(maprun).toBe(3);

    setList([el1, el4, el3, el2]);
    flush();
    expect(rawMapped()).toEqual([
      { i: 0, v: "bread" },
      { i: 1, v: "chips" },
      { i: 2, v: "honey" },
      { i: 3, v: "milk" },
    ]);
    expect(changes).toBe(3);
    expect(maprun).toBe(4);

    dispose();
  });

  test("supports top-level store arrays", () => {
    // Store created outside createRoot so writes don't throw
    const [list, setList] = createStore([
      { i: 0, v: "foo" },
      { i: 1, v: "bar" },
      { i: 2, v: "baz" },
    ]);

    const { mapped, dispose } = createRoot(d => ({
      mapped: createMemo(
        keyArray(
          () => list,
          e => e.i,
          (item, index) => [item, index] as const,
        ),
      ),
      dispose: d,
    }));

    const getUnwrapped = (): [number, string, number][] =>
      mapped().map(([e, index]) => {
        const { i, v } = e();
        return [i, v, index()];
      });

    expect(mapped().length).toBe(3);
    expect(getUnwrapped()).toEqual([
      [0, "foo", 0],
      [1, "bar", 1],
      [2, "baz", 2],
    ]);

    const [a0, a1, a2] = mapped();

    // In Solid 2.0 store setters are draft-first; return a value to perform replacement
    setList(() => [
      { i: 2, v: "foo" },
      { i: 0, v: "bar" },
      { i: 1, v: "baz" },
    ]);
    flush();

    expect(mapped().length).toBe(3);
    expect(getUnwrapped()).toEqual([
      [2, "foo", 0],
      [0, "bar", 1],
      [1, "baz", 2],
    ]);

    const [b0, b1, b2] = mapped();
    expect(a0).toBe(b1);
    expect(a1).toBe(b2);
    expect(a2).toBe(b0);

    dispose();
  });

  test("key entries by prop name", () => {
    const entriesFrom: [string, {}][] = [
      ["0", 0],
      ["1", 1],
      ["2", 2],
      ["3", 3],
    ];
    const entriesTo: [string, {}][] = [
      ["0", 0],
      ["1", 1],
      ["2", 2],
    ];

    const [list, setList] = createSignal<[string, {}][]>(entriesFrom);
    const { mapped, dispose } = createRoot(d => ({
      mapped: createMemo(
        keyArray(
          list,
          v => v[0],
          v => v()[1],
        ),
      ),
      dispose: d,
    }));

    expect(mapped().length).toBe(4);
    expect(mapped()).toEqual([0, 1, 2, 3]);

    setList(entriesTo);
    flush();
    expect(mapped().length).toBe(3);
    expect(mapped()).toEqual([0, 1, 2]);

    dispose();
  });

  test("keeps surviving item roots alive when list updates inside createMemo", () => {
    const [list, setList] = createSignal([el1, el2, el3]);
    const cleaned: number[] = [];

    const { mapped, dispose } = createRoot(d => ({
      mapped: createMemo(
        keyArray(
          list,
          v => v.id,
          v => {
            const id = v().id;
            onCleanup(() => cleaned.push(id));
            return id;
          },
        ),
      ),
      dispose: d,
    }));

    expect(mapped()).toEqual([1, 2, 3]);
    expect(cleaned).toEqual([]);

    setList([el1, el3, el4]);
    flush();
    expect(mapped()).toEqual([1, 3, 4]);
    expect(cleaned).toEqual([2]);

    dispose();
    expect(cleaned.sort()).toEqual([1, 2, 3, 4]);
  });

  test("disposes item root when mapFn throws", () => {
    let shouldThrow = true;
    const cleaned: number[] = [];
    const [list, setList] = createSignal([el1]);

    const { mapped, dispose } = createRoot(d => ({
      mapped: keyArray(
        list,
        v => v.id,
        v => {
          const id = v().id;
          onCleanup(() => cleaned.push(id));
          if (shouldThrow) throw new Error("boom");
          return id;
        },
      ),
      dispose: d,
    }));

    expect(() => mapped()).toThrow("boom");
    expect(cleaned).toEqual([1]);

    shouldThrow = false;
    setList([el1]);
    flush();
    expect(mapped()).toEqual([1]);
    expect(cleaned).toEqual([1]);

    dispose();
    expect(cleaned).toEqual([1, 1]);
  });

  test("retries direct async reads inside row callbacks after settlement", async () => {
    let resolveAsync!: (value: string) => void;
    const pending = new Promise<string>(resolve => {
      resolveAsync = resolve;
    });
    const observed: string[] = [];

    const dispose = createRoot(d => {
      const [list] = createSignal([el1]);
      const asyncVal = createMemo(async () => await pending);
      const rows = createMemo(
        keyArray(
          list,
          v => v.id,
          v => `${v().id}:${asyncVal()}`,
        ),
      );
      const boundary = createLoadingBoundary(
        () => rows().join(","),
        () => "loading",
      );
      createEffect(
        () => boundary(),
        v => void observed.push(v),
      );
      return d;
    });

    flush();
    expect(observed).toEqual(["loading"]);

    resolveAsync("ready");
    await pending;
    await Promise.resolve();
    await Promise.resolve();
    flush();
    expect(observed).toEqual(["loading", "1:ready"]);

    dispose();
  });
});

describe("MapEntries", () => {
  test("simple", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const startingMap = new Map([
      [1, "1"],
      [2, "2"],
      [3, "3"],
    ]);
    const [s] = createSignal(startingMap);
    const unmount = render(
      () => (
        <MapEntries of={s()}>
          {(k, v, i) => (
            <div>
              {i()}. {k}: {v()}
            </div>
          )}
        </MapEntries>
      ),
      container,
    );

    container.childNodes.forEach((v, i) => {
      const k = Array.from(startingMap.keys())[i]!;
      expect(v.textContent).toEqual(`${i}. ${k}: ${startingMap.get(k)}`);
    });

    unmount();
    document.body.removeChild(container);
  });

  test("doesn't change for same values", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const startingMap = new Map([
      [1, "1"],
      [2, "2"],
      [3, "3"],
    ]);
    const [s, set] = createSignal(startingMap);
    const unmount = render(
      () => (
        <MapEntries of={s()}>
          {(k, v, i) => (
            <div>
              {i()}. {k}: {v()}
            </div>
          )}
        </MapEntries>
      ),
      container,
    );

    const oldMapped: ChildNode[] = new Array(container.childNodes.length);
    container.childNodes.forEach((v, i) => {
      const k = Array.from(startingMap.keys())[i]!;
      expect(v.textContent).toEqual(`${i}. ${k}: ${startingMap.get(k)}`);
      oldMapped[k] = v;
    });

    set(new Map(startingMap));
    flush();

    container.childNodes.forEach((v, i) => {
      const k = Array.from(startingMap.keys())[i]!;
      expect(v.textContent).toEqual(`${i}. ${k}: ${startingMap.get(k)}`);
      expect(oldMapped[k]).toBe(v);
    });

    unmount();
    document.body.removeChild(container);
  });

  test("changes value of elements", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const startingMap = new Map([
      [1, "1"],
      [2, "2"],
      [3, "3"],
    ]);
    const [s, set] = createSignal(startingMap);
    const unmount = render(
      () => (
        <MapEntries of={s()}>
          {(k, v, i) => (
            <div>
              {i()}. {k}: {v()}
            </div>
          )}
        </MapEntries>
      ),
      container,
    );

    const oldMapped: ChildNode[] = new Array(container.childNodes.length);
    container.childNodes.forEach((v, i) => {
      const k = Array.from(startingMap.keys())[i]!;
      expect(v.textContent).toEqual(`${i}. ${k}: ${startingMap.get(k)}`);
      oldMapped[k] = v;
    });

    const nextMap = new Map([
      [1, "1"],
      [2, "2?!"],
      [3, "3"],
    ]);
    set(nextMap);
    flush();

    container.childNodes.forEach((v, i) => {
      const k = Array.from(nextMap.keys())[i]!;
      expect(v.textContent).toEqual(`${i}. ${k}: ${nextMap.get(k)}`);
      expect(oldMapped[k]).toBe(v);
    });

    unmount();
    document.body.removeChild(container);
  });

  test("creates new elements", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const startingMap = new Map([
      [1, "1"],
      [2, "2"],
      [3, "3"],
    ]);
    const [s, set] = createSignal(startingMap);
    const unmount = render(
      () => (
        <MapEntries of={s()}>
          {(k, v, i) => (
            <div>
              {i()}. {k}: {v()}
            </div>
          )}
        </MapEntries>
      ),
      container,
    );

    const oldMapped: ChildNode[] = new Array(container.childNodes.length);
    container.childNodes.forEach((v, i) => {
      const k = Array.from(startingMap.keys())[i]!;
      expect(v.textContent).toEqual(`${i}. ${k}: ${startingMap.get(k)}`);
      oldMapped[k] = v;
    });

    const nextMap = new Map([
      [1, "1"],
      [2, "2"],
      [3, "3"],
      [4, "4"],
      [5, "5"],
    ]);
    set(nextMap);
    flush();

    const newMapped: ChildNode[] = new Array(container.childNodes.length);
    container.childNodes.forEach((v, i) => {
      const k = Array.from(nextMap.keys())[i]!;
      expect(v.textContent).toEqual(`${i}. ${k}: ${nextMap.get(k)}`);
      newMapped[k] = v;
    });

    expect(oldMapped[1]).toBe(newMapped[1]);
    expect(oldMapped[2]).toBe(newMapped[2]);
    expect(oldMapped[3]).toBe(newMapped[3]);
    expect(oldMapped.includes(newMapped[4]!)).toEqual(false);
    expect(oldMapped.includes(newMapped[5]!)).toEqual(false);

    unmount();
    document.body.removeChild(container);
  });

  test("deletes unused elements", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const startingMap = new Map([
      [0, "0"],
      [1, "1"],
      [2, "2"],
      [3, "3"],
    ]);
    const [s, set] = createSignal(startingMap);
    const unmount = render(
      () => (
        <MapEntries of={s()}>
          {(k, v, i) => (
            <div>
              {i()}. {k}: {v()}
            </div>
          )}
        </MapEntries>
      ),
      container,
    );

    const oldMapped: ChildNode[] = new Array(container.childNodes.length);
    container.childNodes.forEach((v, i) => {
      const k = Array.from(startingMap.keys())[i]!;
      expect(v.textContent).toEqual(`${i}. ${k}: ${startingMap.get(k)}`);
      oldMapped[k] = v;
    });

    const nextMap = new Map([
      [0, "0"],
      [3, "3"],
    ]);
    set(nextMap);
    flush();

    const newMapped: ChildNode[] = new Array(container.childNodes.length);
    container.childNodes.forEach((v, i) => {
      const k = Array.from(nextMap.keys())[i]!;
      expect(v.textContent).toEqual(`${i}. ${k}: ${nextMap.get(k)}`);
      newMapped[k] = v;
    });

    expect(oldMapped[0]).toBe(newMapped[0]);
    expect(oldMapped[3]).toBe(newMapped[3]);
    expect(newMapped.includes(oldMapped[1]!)).toEqual(false);
    expect(newMapped.includes(oldMapped[2]!)).toEqual(false);

    unmount();
    document.body.removeChild(container);
  });
});

describe("SetValues", () => {
  test("simple", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const startingMap = new Set(["1", "2", "3"]);
    const [s] = createSignal(startingMap);
    const unmount = render(
      () => (
        <SetValues of={s()}>
          {(v, i) => (
            <div>
              {i()}. {v}
            </div>
          )}
        </SetValues>
      ),
      container,
    );

    container.childNodes.forEach((n, i) => {
      const v = Array.from(startingMap.values())[i]!;
      expect(n.textContent).toEqual(`${i}. ${v}`);
    });

    unmount();
    document.body.removeChild(container);
  });

  test("doesn't change for same values", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const startingMap = new Set(["1", "2", "3"]);
    const [s, set] = createSignal(startingMap);
    const unmount = render(
      () => (
        <SetValues of={s()}>
          {(v, i) => (
            <div>
              {i()}. {v}
            </div>
          )}
        </SetValues>
      ),
      container,
    );

    const oldMapped: ChildNode[] = new Array(container.childNodes.length);
    container.childNodes.forEach((n, i) => {
      const v = Array.from(startingMap.values())[i]!;
      expect(n.textContent).toEqual(`${i}. ${v}`);
      oldMapped[i] = n;
    });

    set(new Set(startingMap));
    flush();

    container.childNodes.forEach((n, i) => {
      const v = Array.from(startingMap.values())[i]!;
      expect(n.textContent).toEqual(`${i}. ${v}`);
      expect(oldMapped[i]).toBe(n);
    });

    unmount();
    document.body.removeChild(container);
  });

  test("creates new elements", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const startingMap = new Set(["1", "2", "3"]);
    const [s, set] = createSignal(startingMap);
    const unmount = render(
      () => (
        <SetValues of={s()}>
          {(v, i) => (
            <div>
              {i()}. {v}
            </div>
          )}
        </SetValues>
      ),
      container,
    );

    const oldMapped: ChildNode[] = new Array(container.childNodes.length);
    container.childNodes.forEach((n, i) => {
      const v = Array.from(startingMap.values())[i]!;
      expect(n.textContent).toEqual(`${i}. ${v}`);
      oldMapped[i] = n;
    });

    const nextMap = new Set(["1", "2", "3", "4", "5"]);
    set(nextMap);
    flush();

    const newMapped: ChildNode[] = new Array(container.childNodes.length);
    container.childNodes.forEach((n, i) => {
      const v = Array.from(nextMap.values())[i]!;
      expect(n.textContent).toEqual(`${i}. ${v}`);
      newMapped[i] = n;
    });

    expect(oldMapped[0]).toBe(newMapped[0]);
    expect(oldMapped[1]).toBe(newMapped[1]);
    expect(oldMapped[2]).toBe(newMapped[2]);
    expect(oldMapped.includes(newMapped[3]!)).toEqual(false);
    expect(oldMapped.includes(newMapped[4]!)).toEqual(false);

    unmount();
    document.body.removeChild(container);
  });

  test("deletes unused elements", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const startingMap = new Set(["0", "1", "2", "3"]);
    const [s, set] = createSignal(startingMap);
    const unmount = render(
      () => (
        <SetValues of={s()}>
          {(v, i) => (
            <div>
              {i()}. {v}
            </div>
          )}
        </SetValues>
      ),
      container,
    );

    const oldMapped: ChildNode[] = new Array(container.childNodes.length);
    container.childNodes.forEach((n, i) => {
      const v = Array.from(startingMap.values())[i]!;
      expect(n.textContent).toEqual(`${i}. ${v}`);
      oldMapped[i] = n;
    });

    const nextMap = new Set(["0", "3"]);
    set(nextMap);
    flush();

    const newMapped: ChildNode[] = new Array(container.childNodes.length);
    container.childNodes.forEach((n, i) => {
      const v = Array.from(nextMap.values())[i]!;
      expect(n.textContent).toEqual(`${i}. ${v}`);
      newMapped[i] = n;
    });

    expect(oldMapped[0]).toBe(newMapped[0]);
    expect(oldMapped[3]).toBe(newMapped[1]);
    expect(newMapped.includes(oldMapped[1]!)).toEqual(false);
    expect(newMapped.includes(oldMapped[2]!)).toEqual(false);

    unmount();
    document.body.removeChild(container);
  });
});
