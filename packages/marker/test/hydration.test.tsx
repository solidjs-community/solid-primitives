import { describe, it, expect } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// The marker's per-match roots render JSX, so they must take the same hydration ids on the server
// and the client wherever `highlight` is called from (#1181).
const imports = `import { For, Show } from "solid-js";
import { createMarker, makeSearchRegex } from "@solid-primitives/marker";
function Child(props: { highlight: (s: string, r: RegExp) => unknown }) {
  return <p class="child">{props.highlight("hello world", makeSearchRegex("hello"))}</p>;
}`;

const setup = `const highlight = createMarker(text => <mark>{text()}</mark>);`;

const cases: [string, string, number][] = [
  ["in the component's JSX", `<p>{highlight("hello world", makeSearchRegex("world"))}</p>`, 1],
  ["inside <Show>", `<Show when={true}><p>{highlight("abc", /b/g)}</p></Show>`, 1],
  [
    "inside <For>",
    `<For each={["one two", "two three"]}>{s => <p>{highlight(s, makeSearchRegex("two"))}</p>}</For>`,
    2,
  ],
  ["in a child component", `<Child highlight={highlight} />`, 1],
  ["twice in a row", `<p>{highlight("a b a", /a/g)}</p><p>{highlight("b a b", /b/g)}</p>`, 4],
];

describe("marker hydration", () => {
  it.each(cases)("highlight called %s hydrates its marks", (_, body, marks) =>
    expectPrimitiveHydrates(
      {
        imports,
        setup,
        body: `<div id="value">${body}</div>`,
        inspect: container => {
          const els = container.querySelectorAll("#value mark");
          expect(els).toHaveLength(marks);
          // Every mark is the server-rendered element, inside the document.
          for (const el of els) expect(el.isConnected).toBe(true);
        },
      },
      import.meta.dirname,
    ),
  );

  it("hydrated marks keep updating", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { createSignal } from "solid-js";\n${imports}`,
        setup: `${setup}
  const [text, setText] = createSignal("a b");
  (globalThis as any).__markerSetText = setText;`,
        body: `<p id="value">{highlight(text(), /a|b/g)}</p>`,
        inspect: container => {
          const setText = (globalThis as any).__markerSetText as (v: string) => void;
          delete (globalThis as any).__markerSetText;
          setText("b c a");
          flush();
          const marks = [...container.querySelectorAll("#value mark")];
          expect(marks.map(m => m.textContent)).toEqual(["b", "a"]);
          expect(container.querySelector("#value")!.textContent).toBe("b c a");
        },
      },
      import.meta.dirname,
    ));
});
