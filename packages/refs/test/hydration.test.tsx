import { describe, it, expect, afterEach } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// <Ref>/<Refs> resolve their children with `children()`, a shared node the server creates too;
// the effect that reports the elements is client-only and transparent, so hydration ids line up
// and the children hydrate in place (#1181).
const imports = `import { Ref, Refs } from "@solid-primitives/refs";`;

afterEach(() => {
  delete (globalThis as any).__refs;
});

describe("refs hydration", () => {
  it("<Ref> hydrates its child and reports the server-rendered element", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const report = (el: Element | undefined) => {
    if (typeof window !== "undefined") ((globalThis as any).__refs ??= []).push(el);
  };`,
        body: `<Ref ref={report}><div id="c" ref={el => (el.dataset.hydrated = "yes")}>child</div></Ref>`,
        inspect: container => {
          const child = container.querySelector<HTMLElement>("#c")!;
          expect(child.dataset.hydrated).toBe("yes");
          expect((globalThis as any).__refs).toEqual([child]);
        },
      },
      import.meta.dirname,
    ));

  it("<Refs> hydrates its children and reports the server-rendered elements", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const report = (els: Element[]) => {
    if (typeof window !== "undefined") ((globalThis as any).__refs ??= []).push(els);
  };`,
        body: `<Refs ref={report}>
        <div id="a" ref={el => (el.dataset.hydrated = "yes")}>a</div>
        <span id="b" ref={el => (el.dataset.hydrated = "yes")}>b</span>
      </Refs>`,
        inspect: container => {
          const a = container.querySelector<HTMLElement>("#a")!;
          const b = container.querySelector<HTMLElement>("#b")!;
          expect([a.dataset.hydrated, b.dataset.hydrated]).toEqual(["yes", "yes"]);
          expect((globalThis as any).__refs).toEqual([[a, b]]);
        },
      },
      import.meta.dirname,
    ));

  // The documented way to render an element property in a server-rendered app: the server's
  // items have no `localName`, so render it only once hydration has settled.
  it("resolveFirst's element properties render once hydration has settled", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { resolveFirst } from "@solid-primitives/refs";
import { createHydrationSettled } from "@solid-primitives/utils";`,
        setup: `const settled = createHydrationSettled();
  const child = resolveFirst(() => <span id="c">child</span>);`,
        body: `<b id="v">{settled() ? child()?.localName : ""}</b>{child()}`,
        inspect: container => {
          expect(container.querySelector("#c")).not.toBeNull();
          expect(container.querySelector("#v")!.textContent).toBe("span");
        },
      },
      import.meta.dirname,
    ));
});
