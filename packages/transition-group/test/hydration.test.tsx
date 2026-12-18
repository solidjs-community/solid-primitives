import { describe, expect, it } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// The server returns the initial element(s) and creates no reactive nodes; the client's render
// effect / memo that drive the transition must be transparent, or every element rendered after
// the transition misses its hydration id (#1181). While hydrating, the returned list must also
// hold exactly what the server rendered, `appear` included, so the server's elements are claimed.
const imports = `import { createMemo, createSignal } from "solid-js";
import { createSwitchTransition, createListTransition } from "@solid-primitives/transition-group";`;

const switchSetup = (options: string) => `const [show, setShow] = createSignal(true);
  (globalThis as any).__tgSet = setShow;
  const el = createMemo(() => (show() ? <b class="item">1</b> : undefined));
  const rendered = createSwitchTransition(el, ${options});
  (globalThis as any).__tgRead = rendered;`;

const listSetup = (options: string) => `const [items, setItems] = createSignal([1, 2]);
  (globalThis as any).__tgSet = setItems;
  const els = createMemo(() => items().map(i => <li class="item">{i}</li>));
  const rendered = createListTransition(els, ${options});
  (globalThis as any).__tgRead = rendered;`;

const take = () => {
  const g = globalThis as any;
  const result = { set: g.__tgSet, read: g.__tgRead };
  delete g.__tgSet;
  delete g.__tgRead;
  return result as { set: (v: any) => void; read: () => unknown[] };
};

describe("transition-group hydration", () => {
  it.each([
    ["default", `{}`],
    ["appear", `{ appear: true }`],
    ["out-in", `{ mode: "out-in" }`],
    ["in-out", `{ mode: "in-out", appear: true }`],
  ])(
    "createSwitchTransition (%s) claims the server element and keeps later siblings hydrating",
    (_, options) =>
      expectPrimitiveHydrates(
        {
          imports,
          setup: switchSetup(options),
          body: `<span id="switch">{rendered()}</span>`,
          inspect: container => {
            const { set, read } = take();
            const items = container.querySelectorAll("#switch .item");
            expect(items).toHaveLength(1);
            expect(read()).toEqual([items[0]]);
            // Still reactive after hydration.
            set(false);
            flush();
            expect(container.querySelectorAll("#switch .item")).toHaveLength(0);
          },
        },
        import.meta.dirname,
      ),
  );

  it.each([
    ["default", `{ onChange: ({ removed, finishRemoved }) => finishRemoved(removed) }`],
    [
      "appear",
      `{ appear: true, onChange: ({ removed, finishRemoved }) => finishRemoved(removed) }`,
    ],
    ["exitMethod: remove", `{ exitMethod: "remove", onChange: () => {} }`],
  ])(
    "createListTransition (%s) claims the server elements and keeps later siblings hydrating",
    (_, options) =>
      expectPrimitiveHydrates(
        {
          imports,
          setup: listSetup(options),
          body: `<ul id="list">{rendered()}</ul>`,
          inspect: container => {
            const { set, read } = take();
            const items = [...container.querySelectorAll("#list .item")];
            expect(items.map(i => i.textContent)).toEqual(["1", "2"]);
            expect(read()).toEqual(items);
            set([1]);
            flush();
            expect([...container.querySelectorAll("#list .item")].map(i => i.textContent)).toEqual([
              "1",
            ]);
          },
        },
        import.meta.dirname,
      ),
  );
});
