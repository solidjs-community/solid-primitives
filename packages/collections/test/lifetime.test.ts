import { describe, expect, it } from "vitest";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { flush } from "solid-js";
import { createReactiveMap } from "../src/index.js";
import { deferred, observe, root } from "./helpers.js";

setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

// Fixtures below avoid retaining what they measure: readers return nothing,
// and computes are created outside the scope that allocates the values.
const pendingCompute = (gate: { promise: Promise<Map<any, any>> }) => () => gate.promise;

async function collect(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await new Promise(resolve => setTimeout(resolve, 0));
    flush();
    gc();
  }
}

describe("collection lifetime", () => {
  it("releases its input and deleted entries", async () => {
    const refs = (() => {
      const key = {},
        value = {},
        input = [[key, value] as const];
      const map = createReactiveMap<object, object>(input);
      const reader = observe(() => void map.get(key));
      map.delete(key);
      flush();
      // The reader's own closure holds the key; once it is gone, nothing should.
      reader.dispose();
      return { map, key: new WeakRef(key), value: new WeakRef(value), input: new WeakRef(input) };
    })();
    await collect();
    expect(refs.map.size).toBe(0);
    expect(refs.input.deref()).toBeUndefined();
    expect(refs.value.deref()).toBeUndefined();
    expect(refs.key.deref()).toBeUndefined();
  });

  it("releases object keys whose readers are gone, even while pending", async () => {
    const gate = deferred<Map<object, number>>();
    const compute = pendingCompute(gate);
    const map = root(() => createReactiveMap(compute));
    const key = (() => {
      const key = {};
      observe(() => void map.get(key)).dispose();
      return new WeakRef(key);
    })();
    await collect();
    expect(key.deref()).toBeUndefined();
    gate.resolve(new Map());
  });
});
