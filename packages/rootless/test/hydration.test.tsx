import { describe, it, expect } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// rootless has no client-only path: every root it creates is created on the server too, in the
// same place. These tests make sure those roots keep their hydration ids, including when they're
// created lazily from a descendant scope (the documented createRootPool usage), which must not
// shift ids or trip Solid's RUN_WITH_ANCESTOR_OWNER warning (#1181).
const imports = `import { createSignal, createMemo, getOwner } from "solid-js";
import { Show, For } from "@solidjs/web";
import {
  createSubRoot,
  createDisposable,
  createCallback,
  createSingletonRoot,
  createHydratableSingletonRoot,
  createRootPool,
} from "@solid-primitives/rootless";`;

const clickAll = (container: HTMLElement, selector: string) => {
  const els = container.querySelectorAll<HTMLButtonElement>(selector);
  expect(els.length).toBeGreaterThan(0);
  els.forEach(el => el.click());
  flush();
  return els;
};

// A pooled root renders a button with its own state: after hydration the server-rendered button
// must be claimed (its click handler attached) and keep updating.
const counterPool = (args: string) => `
  const useCounter = createRootPool((${args}) => {
    const [count, setCount] = createSignal(0);
    return <button class="pooled" onClick={() => setCount(c => c + 1)}>{count()}</button>;
  });`;

const expectCountersWork = (container: HTMLElement) => {
  const buttons = clickAll(container, "button.pooled");
  buttons.forEach(b => expect(b.textContent).toBe("1"));
};

describe("rootless hydration", () => {
  it("createSubRoot", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const v = createSubRoot(() => createMemo(() => "sub"));`,
        body: `<b>{v()}</b>`,
      },
      import.meta.dirname,
    ));

  it("createDisposable", () =>
    expectPrimitiveHydrates(
      { imports, setup: `createDisposable(() => { createMemo(() => 1); });` },
      import.meta.dirname,
    ));

  it("createCallback", () =>
    expectPrimitiveHydrates(
      { imports, setup: `const cb = createCallback(() => getOwner()); cb();` },
      import.meta.dirname,
    ));

  it("createSingletonRoot created at module level", () =>
    expectPrimitiveHydrates(
      {
        imports: `${imports}\nconst useState = createSingletonRoot(() => createMemo(() => "shared"));`,
        setup: `const a = useState(); const b = useState();`,
        body: `<b>{a()}{b()}</b>`,
      },
      import.meta.dirname,
    ));

  it("createSingletonRoot created in a component, used in a descendant scope", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const useState = createSingletonRoot(() => createMemo(() => "shared"));`,
        body: `<Show when={true}>{(() => { const s = useState(); return <b>{s()}</b>; })()}</Show>`,
      },
      import.meta.dirname,
    ));

  it("createHydratableSingletonRoot created at module level", () =>
    expectPrimitiveHydrates(
      {
        imports: `${imports}\nconst useState = createHydratableSingletonRoot(() => createMemo(() => "shared"));`,
        setup: `const a = useState(); const b = useState();`,
        body: `<b>{a()}{b()}</b>`,
      },
      import.meta.dirname,
    ));

  // While hydrating, every call creates its own root; those roots must be disposed with the
  // component that made them, not left running (a module-level singleton has no owner of its own).
  it("createHydratableSingletonRoot disposes the per-call roots made while hydrating", async () => {
    const counts = ((globalThis as any).__rootlessRoots = { created: 0, disposed: 0 });
    await expectPrimitiveHydrates(
      {
        imports: `${imports}
import { onCleanup } from "solid-js";
const useState = createHydratableSingletonRoot(() => {
  // the server render runs in a subprocess, where this is undefined
  const counts = globalThis.__rootlessRoots;
  if (counts) {
    counts.created++;
    onCleanup(() => counts.disposed++);
  }
  return createMemo(() => "shared");
});`,
        setup: `const a = useState(); const b = useState();`,
        body: `<b>{a()}{b()}</b>`,
      },
      import.meta.dirname,
    );
    expect(counts.created).toBeGreaterThan(0);
    expect(counts.disposed).toBe(counts.created);
  });

  it("createHydratableSingletonRoot created in a component, used in a descendant scope", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const useState = createHydratableSingletonRoot(() => createMemo(() => "shared"));`,
        body: `<Show when={true}>{(() => { const s = useState(); return <b>{s()}</b>; })()}</Show>`,
      },
      import.meta.dirname,
    ));

  it("createRootPool called in the component body", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `${counterPool("")} const a = useCounter(); const b = useCounter();`,
        body: `{a}{b}`,
        inspect: expectCountersWork,
      },
      import.meta.dirname,
    ));

  // The README/JSDoc pattern: the pool is created in the component and called from <Show>.
  it("createRootPool called inside <Show>", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: counterPool(""),
        body: `<Show when={true}>{useCounter()}</Show><Show when={true}>{useCounter()}</Show>`,
        inspect: expectCountersWork,
      },
      import.meta.dirname,
    ));

  it("createRootPool with an active accessor, called inside <Show>", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: counterPool("arg, active"),
        body: `<Show when={true}>{useCounter(1)}</Show>`,
        inspect: expectCountersWork,
      },
      import.meta.dirname,
    ));

  it("createRootPool called inside <For>", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: counterPool("item"),
        body: `<For each={["a", "b", "c"]}>{item => useCounter(item)}</For>`,
        inspect: container => {
          expect(container.querySelectorAll("button.pooled")).toHaveLength(3);
          expectCountersWork(container);
        },
      },
      import.meta.dirname,
    ));
});
