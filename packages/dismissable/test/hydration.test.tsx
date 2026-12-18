import { describe, it, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// The server returns a stub and creates no reactive nodes; on the client the layer's effect and
// `isTop` memo are transparent, so hydration ids line up (#1181).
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
  // report the registered layer once it is read after hydration.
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
});
