import { describe, it, expect } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// The server returns a stub and creates no reactive nodes; on the client the layer's effect is
// transparent and `isTop` is a plain getter, so hydration ids line up (#1181).
const imports = `import { createSignal } from "solid-js";
import { createDismissableLayer } from "@solid-primitives/dismissable";`;

describe("dismissable hydration", () => {
  it("createDismissableLayer keeps later siblings hydrating", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [el, setEl] = createSignal<HTMLElement>();
  createDismissableLayer({ ref: el, onDismiss: () => {} });`,
        body: `<div ref={setEl}>layer</div>`,
      },
      import.meta.dirname,
    ));

  // The server stub's `isTop` is `false`; while hydrating the client must render the same, then
  // report the registered layer once hydration has settled.
  it("createDismissableLayer's isTop reads false while hydrating, then the live value", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { untrack } from "solid-js";\n${imports}`,
        setup: `const [el, setEl] = createSignal<HTMLElement>();
  const { isTop } = createDismissableLayer({ ref: el, onDismiss: () => {} });
  (globalThis as any).__dismissableHydrating = untrack(isTop);
  (globalThis as any).__dismissableIsTop = isTop;`,
        body: `<div ref={setEl}>layer</div><b id="top">{String(isTop())}</b>`,
        inspect: container => {
          const g = globalThis as any;
          const hydrating = g.__dismissableHydrating;
          const isTop = g.__dismissableIsTop as () => boolean;
          delete g.__dismissableHydrating;
          delete g.__dismissableIsTop;
          expect(hydrating).toBe(false);
          expect(isTop()).toBe(true);
          expect(container.querySelector("#top")!.textContent).toBe("true");
        },
      },
      import.meta.dirname,
    ));

  // A layer created outside hydration (a module-level root runs before hydrate()) has no
  // hydration to wait for, so its `createHydrationSettled()` is always true. Reads made while
  // hydrating must still return the server's `false`, and readers must switch to the live value
  // once hydration ends, even if the layer stack doesn't change again.
  it("createDismissableLayer created before hydration updates isTop's readers when hydration ends", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { createRoot, flush, untrack } from "solid-js";
import { createDismissableLayer } from "@solid-primitives/dismissable";
const layerEl = typeof document === "undefined" ? undefined : document.body.appendChild(document.createElement("div"));
const [layer, disposeLayer] = createRoot(dispose => [createDismissableLayer({ ref: () => layerEl, onDismiss: () => {} }), dispose] as const);
flush();`,
        setup: `(globalThis as any).__dismissableHydrating = untrack(layer.isTop);
  (globalThis as any).__dismissableLayer = { layer, disposeLayer, layerEl };`,
        body: `<b id="top">{String(layer.isTop())}</b>`,
        inspect: container => {
          const g = globalThis as any;
          const hydrating = g.__dismissableHydrating;
          const { layer, disposeLayer, layerEl } = g.__dismissableLayer;
          delete g.__dismissableHydrating;
          delete g.__dismissableLayer;
          try {
            flush();
            expect(hydrating).toBe(false);
            expect(layer.isTop()).toBe(true);
            expect(container.querySelector("#top")!.textContent).toBe("true");
          } finally {
            disposeLayer();
            layerEl.remove();
          }
        },
      },
      import.meta.dirname,
    ));
});
