import { renderHydrationRoundTrip } from "../../../scripts/test-utils/hydration-harness.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";
import { createRoot, createSignal, createTrackedEffect, flush } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  createDerivedStaticStore,
  createHydratableStaticStore,
  createStaticStore,
} from "../src/index.js";

describe("createStaticStore", () => {
  test("individual keys only update when changed", () => {
    let aUpdates = -1;

    const { dispose, setState } = createRoot(dispose => {
      const _shape = { a: 1, b: 2, c: 3, d: [0, 1, 2] };
      const [state, setState] = createStaticStore(_shape);

      expect(state).toEqual(_shape);
      expect(_shape, "original input shouldn't be mutated").toEqual({
        a: 1,
        b: 2,
        c: 3,
        d: [0, 1, 2],
      });

      setState({ a: 9, d: [3, 2, 1] });

      expect(state).toEqual({ a: 9, b: 2, c: 3, d: [3, 2, 1] });
      expect(_shape, "original input shouldn't be mutated").toEqual({
        a: 1,
        b: 2,
        c: 3,
        d: [0, 1, 2],
      });

      setState("a", prev => prev + 1);
      expect(state.a).toBe(10);

      createTrackedEffect(() => {
        state.a;
        aUpdates++;
      });

      return { dispose, setState };
    });

    flush();
    expect(aUpdates).toBe(0);

    setState({ b: 3 });
    flush();
    expect(aUpdates).toBe(0);
    setState("a", 4);
    flush();
    expect(aUpdates).toBe(1);

    dispose();
  });
});

describe("createHydratableStaticStore", () => {
  test("createHydratableStaticStore() - CSR", () => {
    const [state, setState] = createHydratableStaticStore({ foo: "server" }, () => ({
      foo: "client",
    }));
    expect(state).toEqual({ foo: "client" });
    expect(setState).toBeInstanceOf(Function);
  });
});

describe("createDerivedStaticStore", () => {
  test("individual keys only update when changed", () => {
    let aUpdates = -1;
    const _shape = { a: 1, b: 2, c: 3, d: [0, 1, 2] };
    const [s, set] = createSignal(_shape);

    const { dispose, state } = createRoot(dispose => {
      const state = createDerivedStaticStore(s);

      createTrackedEffect(() => {
        state.a;
        aUpdates++;
      });

      return { dispose, state };
    });

    flush();
    expect(state).toEqual(_shape);
    expect(aUpdates).toBe(0);

    set(p => ({ ...p, a: 9, d: [3, 2, 1] }));
    flush();
    expect(state).toEqual({ a: 9, b: 2, c: 3, d: [3, 2, 1] });
    expect(_shape, "original input shouldn't be mutated").toEqual({
      a: 1,
      b: 2,
      c: 3,
      d: [0, 1, 2],
    });
    expect(aUpdates).toBe(1);

    set(p => ({ ...p, b: 3 }));
    flush();
    expect(aUpdates).toBe(1);

    set(p => ({ ...p, a: 4 }));
    flush();
    expect(aUpdates).toBe(2);

    dispose();
  });
});

test("hydrates primitive output and its following sibling", async () => {
  const result = await renderHydrationRoundTrip(
    `
    import { createHydratableStaticStore } from "@solid-primitives/static-store";
    function Child() { createHydratableStaticStore({ value: false }, () => ({ value: true })); return <button ref={el => el.dataset.bound = "child"}>child</button>; }
    export default function App() { return <><Child /><span ref={el => el.dataset.bound = "sibling"}>sibling</span></>; }
  `,
    import.meta.dirname,
  );
  try {
    expect(result.consoleMessages).toEqual([]);
    expect(result.container.querySelector("button")).toBe(result.serverNodes[0]);
    expect(result.container.querySelector("span")).toBe(result.serverNodes[1]);
    expect((result.serverNodes[0] as HTMLElement).dataset.bound).toBe("child");
    expect((result.serverNodes[1] as HTMLElement).dataset.bound).toBe("sibling");
  } finally {
    result.cleanup();
  }
});

describe("createHydratableStaticStore after hydration", () => {
  afterEach(() => {
    delete (globalThis as any).__set;
    vi.unstubAllGlobals();
  });

  test.each([
    ["key", (set: any) => set("md", true)],
    ["object", (set: any) => set({ md: true })],
    ["function", (set: any) => set(() => ({ md: true }))],
  ])("keeps keys written before the frame (%s form) and initializes the rest", async (_, write) => {
    const frames = stubAnimationFrames();
    const result = await renderHydrationRoundTrip(
      `
    import { createHydratableStaticStore } from "@solid-primitives/static-store";
    export default function App() {
      const [state, setState] = createHydratableStaticStore(
        { sm: false, md: false },
        () => ({ sm: true, md: false }),
      );
      (globalThis as any).__set = setState;
      return <span>{String(state.sm)},{String(state.md)}</span>;
    }
  `,
      import.meta.dirname,
    );
    try {
      expect(result.consoleMessages).toEqual([]);
      expect(result.container.querySelector("span")!.textContent).toBe("false,false");
      // e.g. one breakpoint's change event fires before the first frame
      write((globalThis as any).__set);
      await frames.flush();
      expect(result.container.querySelector("span")!.textContent).toBe("true,true");
    } finally {
      result.cleanup();
    }
  });
});
