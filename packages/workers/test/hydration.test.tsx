import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { flush, untrack } from "solid-js";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
} from "../../../scripts/test-utils/hydration-harness.ts";

// jsdom has no Worker. createReactiveWorker only needs one to post to and listen on; install an
// inert stub and restore whatever was there before: vitest runs files in one worker
// (isolate: false).
const originalWorker = (globalThis as any).Worker;
beforeAll(() => {
  (globalThis as any).Worker = class {
    postMessage() {}
    addEventListener() {}
    removeEventListener() {}
    terminate() {}
  };
});
afterAll(() => {
  (globalThis as any).Worker = originalWorker;
});

const imports = `import { Loading, untrack } from "solid-js";
import { createWorkerQuery, createReactiveWorker } from "@solid-primitives/workers";
// Resolved by the test (globalThis.__resolveAnswer), so it can't land before the assertions on
// the served \`undefined\`.
const answer = () =>
  new Promise<number>(resolve => ((globalThis as any).__resolveAnswer = () => resolve(42)));`;

// The server creates no reactive nodes for these primitives (createReactiveWorker's stores and
// signal are plain values on both sides); every node the client creates after the isServer guard
// is transparent, so hydration ids line up (#1181).
const cases: [string, string, string][] = [
  ["createWorkerQuery, not read", `createWorkerQuery(answer);`, ""],
  [
    "createReactiveWorker with inputs",
    `const w = createReactiveWorker("/worker.js", { inputs: { a: 1, b: 2 }, outputs: { sum: 3 } });`,
    `<b id="v">{w.outputs.sum}|{String(w.error())}</b>`,
  ],
];

describe("workers hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup, body) =>
    expectPrimitiveHydrates({ imports, setup, body }, import.meta.dirname),
  );
});

// The server rendered `undefined`. While hydrating, the client must read the same instead of
// suspending (which would defer the root mount or leave a <Loading> boundary's server markup
// unclaimed), and keep it until the first result arrives rather than going pending at settle.
describe("workers hydration: values read during render", () => {
  const take = <T,>(key: string): T => {
    const value = (globalThis as any)[key] as T;
    delete (globalThis as any)[key];
    return value;
  };

  it.each([
    ["without <Loading>", `<b id="v">{String(q())}</b>`],
    [
      "inside <Loading>",
      `<Loading fallback={<i id="fallback">loading</i>}><b id="v">{String(q())}</b></Loading>`,
    ],
  ])("createWorkerQuery read %s serves undefined until the result", async (_, body) => {
    const result = await renderHydrationRoundTrip(
      `${imports}
export default function App() {
  const q = createWorkerQuery(answer);
  (globalThis as any).__workerQuery = q;
  (globalThis as any).__workerHydrating = untrack(q);
  return (
    <div>
      ${body}
      <p id="hydration-sibling" ref={el => { el.dataset.hydrated = "yes"; }}>after</p>
    </div>
  );
}`,
      import.meta.dirname,
    );
    try {
      flush();
      expect(result.consoleMessages).toEqual([]);
      expect(
        result.container.querySelector<HTMLElement>("#hydration-sibling")!.dataset.hydrated,
      ).toBe("yes");
      const q = take<() => number | undefined>("__workerQuery");
      expect(take<unknown>("__workerHydrating")).toBeUndefined();
      expect(result.container.querySelector("#fallback")).toBeNull();
      expect(result.container.querySelector("#v")!.textContent).toBe("undefined");
      take<() => void>("__resolveAnswer")();
      await new Promise(resolve => setTimeout(resolve, 0));
      flush();
      expect(untrack(q)).toBe(42);
      expect(result.container.querySelector("#v")!.textContent).toBe("42");
    } finally {
      result.cleanup();
    }
  });
});

// A query that rejects must still reach <Errored>: the error flips the reader from the served
// `undefined` to `query()`, which throws. The internal `ready` effect handles the rejection
// itself, so nothing is logged to the console. (The fallbacks take `err`: in dev, <Errored> itself
// logs the error when its fallback takes no arguments.)
describe("workers hydration: rejected query", () => {
  it("createWorkerQuery created while hydrating surfaces a rejection to <Errored>", async () => {
    const result = await renderHydrationRoundTrip(
      `import { Errored, untrack } from "solid-js";
import { createWorkerQuery } from "@solid-primitives/workers";
export default function App() {
  const q = createWorkerQuery(
    () => new Promise<number>((_, reject) => setTimeout(() => reject(new Error("boom")), 5)),
  );
  (globalThis as any).__workerHydrating = untrack(q);
  return (
    <div>
      <Errored fallback={err => <i id="err">{err() ? "caught" : ""}</i>}>
        <b id="v">{String(q())}</b>
      </Errored>
    </div>
  );
}`,
      import.meta.dirname,
    );
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      flush();
      expect(result.consoleMessages).toEqual([]);
      expect((globalThis as any).__workerHydrating).toBeUndefined();
      expect(result.container.querySelector("#v")!.textContent).toBe("undefined");
      await new Promise(resolve => setTimeout(resolve, 30));
      flush();
      expect(result.container.querySelector("#err")?.textContent).toBe("caught");
      expect(result.container.querySelector("#v")).toBeNull();
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
      delete (globalThis as any).__workerHydrating;
      result.cleanup();
    }
  });

  it("createWorkerQuery in a client-only render logs nothing for a handled rejection", async () => {
    const { render } = await import("@solidjs/web");
    const { createComponent, Errored } = await import("solid-js");
    const { createWorkerQuery } = await import("../src/index.ts");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const container = document.createElement("div");
    let dispose: (() => void) | undefined;
    try {
      dispose = render(() => {
        const q = createWorkerQuery(
          () => new Promise<number>((_, reject) => setTimeout(() => reject(new Error("boom")), 5)),
        );
        return createComponent(Errored, {
          fallback: (err: () => unknown) => (err() ? "caught" : ""),
          get children() {
            return String(q());
          },
        });
      }, container);
      flush();
      await new Promise(resolve => setTimeout(resolve, 30));
      flush();
      expect(container.textContent).toBe("caught");
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
      dispose?.();
    }
  });
});

// The returned reader gates hydration reads, but must stay a refresh target like the memo it
// wraps: `refresh(query)` re-runs the query (INVALID_REFRESH_TARGET otherwise).
describe("workers: refresh", () => {
  it("refresh() re-runs a createWorkerQuery in a client-only root", async () => {
    const { createRoot, refresh, resolve } = await import("solid-js");
    const { createWorkerQuery } = await import("../src/index.ts");
    let runs = 0;
    let dispose: (() => void) | undefined;
    try {
      const query = createRoot(d => {
        dispose = d;
        return createWorkerQuery(async () => ++runs);
      });
      expect(await resolve(query)).toBe(1);
      expect(await refresh(query)).toBe(2);
    } finally {
      dispose?.();
    }
  });
});

// Created outside hydration, the first load suspends to the nearest <Loading>, as before #1181:
// only a query created while hydrating declares `undefined` as its loading value. The choice is
// made per query at creation, never by whichever reader happens to read it first.
describe("workers: client-only first load", () => {
  it("createWorkerQuery suspends to <Loading> until the first result", async () => {
    const { render } = await import("@solidjs/web");
    const { createComponent, Loading } = await import("solid-js");
    const { createWorkerQuery } = await import("../src/index.ts");
    let release!: (n: number) => void;
    const container = document.createElement("div");
    const dispose = render(() => {
      const q = createWorkerQuery(() => new Promise<number>(r => (release = r)));
      return createComponent(Loading, {
        fallback: "pending",
        get children() {
          return String(q());
        },
      });
    }, container);
    try {
      flush();
      expect(container.textContent).toBe("pending");
      release(42);
      await new Promise(resolve => setTimeout(resolve, 0));
      flush();
      expect(container.textContent).toBe("42");
    } finally {
      dispose();
    }
  });
});
