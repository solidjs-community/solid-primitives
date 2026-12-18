import { describe, it, expect } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import { createSignal, untrack } from "solid-js";
import {
  createLatest,
  createLatestMany,
  createLazyMemo,
  createMemoCache,
  createPureReaction,
  createReducer,
  createWritableMemo,
} from "@solid-primitives/memo";`;

// Every node a primitive creates only on the client must be transparent, so later siblings keep
// their hydration ids (#1181). createLazyMemo (and createLatestMany, built on it) and the reaction
// createPureReaction's track() creates are client-only.
const cases: [string, string][] = [
  ["createLatest", `const [a] = createSignal(1); createLatest([a]);`],
  [
    "createLatestMany",
    `const [a] = createSignal(1); const [b] = createSignal("h"); createLatestMany([a, b]);`,
  ],
  ["createLazyMemo, unread", `const [a] = createSignal(1); createLazyMemo(() => a() * 2);`],
  ["createWritableMemo", `const [a] = createSignal(1); createWritableMemo(() => a() * 2);`],
  [
    "createWritableMemo with an initial value",
    `const [a] = createSignal(1); createWritableMemo(p => a() + p, 0);`,
  ],
  ["createMemoCache", `const [a] = createSignal(1); createMemoCache(a, n => n * 2);`],
  ["createReducer", `createReducer((n: number) => n + 1, 0);`],
  ["createPureReaction, untracked", `createPureReaction(() => {});`],
  [
    "createPureReaction with track() during render",
    `const [a] = createSignal(1); const track = createPureReaction(() => {}); track(() => a());`,
  ],
];

describe("memo hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});

describe("memo hydration: values read during render", () => {
  it("createLazyMemo reads the server's value while hydrating and updates after", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [a, setA] = createSignal(2);
  const double = createLazyMemo(() => a() * 2);
  (globalThis as any).__memoLazy = { setA, double };`,
        body: `<b id="value">{double()}</b>`,
        inspect: container => {
          const { setA, double } = (globalThis as any).__memoLazy;
          delete (globalThis as any).__memoLazy;
          expect(container.querySelector("#value")!.textContent).toBe("4");
          expect(double()).toBe(4);
          setA(5);
          flush();
          expect(container.querySelector("#value")!.textContent).toBe("10");
        },
      },
      import.meta.dirname,
    ));

  it("createLatestMany reads the server's value while hydrating", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [a] = createSignal(1);
  const [b] = createSignal("h");
  const latest = createLatestMany([a, b]);
  (globalThis as any).__memoLatestMany = untrack(latest);`,
        body: `<b id="value">{latest().join(",")}</b>`,
        inspect: container => {
          const atHydration = (globalThis as any).__memoLatestMany;
          delete (globalThis as any).__memoLatestMany;
          expect(container.querySelector("#value")!.textContent).toBe("1,h");
          expect(atHydration.join(",")).toBe("1,h");
        },
      },
      import.meta.dirname,
    ));
});
