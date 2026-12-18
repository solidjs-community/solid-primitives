import { describe, it, expect } from "vitest";
import { flush } from "solid-js";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
} from "../../../scripts/test-utils/hydration-harness.ts";

// The server returns stubs and creates no reactive nodes for these primitives, except for the
// context Provider, which renders the same context owner on both sides. Every node the client
// creates after the `isServer` guard is transparent (or lives in a detached root), so hydration
// ids line up (#1181).
const imports = `import {
  createDragContext,
  createDraggable,
  createDroppable,
  createNativeDroppable,
  createSortable,
} from "@solid-primitives/drag-drop";`;

const press = (el: Element, key: string) => {
  el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  flush();
};
const hydrated = `ref={el => (el.dataset.hydrated = "yes")}`;

describe("drag-drop hydration", () => {
  it("createDragContext without rendering its Provider", () =>
    expectPrimitiveHydrates(
      { imports, setup: `const ctx = createDragContext();` },
      import.meta.dirname,
    ));

  it("createDragContext's Provider hydrates its children", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const ctx = createDragContext();`,
        body: `<ctx.Provider><span id="in" ${hydrated}>{String(ctx.active())}</span></ctx.Provider>`,
        inspect: container => {
          const inner = container.querySelector<HTMLElement>("#in")!;
          expect(inner.dataset.hydrated).toBe("yes");
          expect(inner.textContent).toBe("null");
        },
      },
      import.meta.dirname,
    ));

  it("createDraggable without a context", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const drag = createDraggable("a", undefined, { draggingClass: "dragging" });`,
        body: `<div id="dr" ref={drag.ref}>{String(drag.isDragging())} {JSON.stringify(drag.transform())}</div>`,
        inspect: container => {
          const el = container.querySelector<HTMLElement>("#dr")!;
          expect(el.textContent).toBe("false null");
          // The listeners are attached to the hydrated element.
          press(el, " ");
          expect(el.textContent).toBe('true {"x":0,"y":0}');
          expect(el.classList.contains("dragging")).toBe(true);
        },
      },
      import.meta.dirname,
    ));

  it("createDraggable and createDroppable inside a Provider", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const ctx = createDragContext();
  const Drag = () => {
    const drag = createDraggable("a", undefined, { draggingClass: "dragging" });
    return <div id="dr" ref={drag.ref}>{String(drag.isDragging())} {JSON.stringify(drag.transform())}</div>;
  };
  const Drop = () => {
    const drop = createDroppable("z");
    return <div id="dz" ref={drop.ref}>{String(drop.isOver())} {String(drop.active())}</div>;
  };`,
        body: `<ctx.Provider><Drag /><Drop /><span id="in" ${hydrated}>in</span></ctx.Provider>`,
        inspect: container => {
          expect(container.querySelector<HTMLElement>("#in")!.dataset.hydrated).toBe("yes");
          const dr = container.querySelector<HTMLElement>("#dr")!;
          expect(dr.textContent).toBe("false null");
          expect(container.querySelector("#dz")!.textContent).toBe("false null");
          press(dr, " ");
          expect(dr.textContent).toBe('true {"x":0,"y":0}');
          expect(dr.classList.contains("dragging")).toBe(true);
          press(dr, "Escape");
        },
      },
      import.meta.dirname,
    ));

  it("createSortable inside a Provider", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const ctx = createDragContext();
  const Item = (props: { id: string }) => {
    const sortable = createSortable(props.id);
    return <div id={props.id} ref={sortable.ref}>{String(sortable.isDragging())} {String(sortable.isOver())}</div>;
  };`,
        body: `<ctx.Provider><Item id="s1" /><Item id="s2" /></ctx.Provider>`,
        inspect: container => {
          expect(container.querySelector("#s1")!.textContent).toBe("false false");
          expect(container.querySelector("#s2")!.textContent).toBe("false false");
        },
      },
      import.meta.dirname,
    ));

  it("createNativeDroppable", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const drop = createNativeDroppable();`,
        body: `<div id="nd" ref={drop.ref}>{String(drop.isOver())}</div>`,
        inspect: container => {
          const el = container.querySelector<HTMLElement>("#nd")!;
          expect(el.textContent).toBe("false");
          el.dispatchEvent(new Event("dragenter", { bubbles: true }));
          flush();
          expect(el.textContent).toBe("true");
        },
      },
      import.meta.dirname,
    ));

  // Without a context, createDroppable logs a client-only dev warning (a missing Provider), so
  // check the round trip by hand and ignore that one message.
  it("createDroppable without a context", async () => {
    const result = await renderHydrationRoundTrip(
      `${imports}
export default function App() {
  const drop = createDroppable("z");
  return (
    <div>
      <div id="dz" ref={drop.ref}>{String(drop.isOver())}</div>
      <p id="sibling" ${hydrated}>after</p>
    </div>
  );
}
`,
      import.meta.dirname,
    );
    try {
      flush();
      expect(
        result.consoleMessages.filter(m => !m.includes("without a createDragContext ancestor")),
      ).toEqual([]);
      expect(result.container.querySelector<HTMLElement>("#sibling")!.dataset.hydrated).toBe("yes");
    } finally {
      result.cleanup();
    }
  });
});
