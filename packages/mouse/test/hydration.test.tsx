import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";

describe("createPositionToElement hydration", () => {
  let result: HydrationRoundTripResult | undefined;

  afterEach(() => {
    result?.cleanup();
    result = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(["accessor", "element"])(
    "hydrates the %s target and measures it after hydration, not inside hydrate()",
    async path => {
      const frames = stubAnimationFrames();
      const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
      result = await renderHydrationRoundTrip(
        `
import { createSignal } from "solid-js";
import { isServer } from "@solidjs/web";
import { createPositionToElement } from "@solid-primitives/mouse";

export default function App() {
  const [target, setTarget] = createSignal<HTMLDivElement>();
  const pos = createPositionToElement(${path === "accessor" ? "target" : 'isServer ? undefined as any : document.getElementById("measured")!'}, () => ({ x: 5, y: 5 }));
  return <><div id="measured" ref={setTarget}>measured</div><span>{String(pos.isInside)}</span><p ref={el => { el.dataset.bound = "yes"; }}>after</p></>;
}
`,
        import.meta.dirname,
      );
      expect(result.consoleMessages).toEqual([]);
      result.serverNodes.forEach((node, index) => {
        expect(result!.container.childNodes[index]).toBe(node);
      });
      expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");
      expect(rect).not.toHaveBeenCalled();

      await frames.flush();
      expect(rect).toHaveBeenCalled();
    },
  );
});

// The server returns the fallback object and creates no reactive nodes; the client's effect
// that re-attaches listeners to an accessor target must be transparent (#1181).
describe("mouse hydration: ids", () => {
  const imports = `import { createSignal } from "solid-js";
import { createMousePosition, useMousePosition, createPositionToElement } from "@solid-primitives/mouse";`;

  const cases: [string, string][] = [
    ["createMousePosition()", `createMousePosition();`],
    [
      "createMousePosition with an accessor target",
      `const [el] = createSignal<HTMLElement>(); createMousePosition(el);`,
    ],
    ["createMousePosition with a window accessor", `createMousePosition(() => window);`],
    ["useMousePosition", `useMousePosition();`],
    [
      "createPositionToElement with an accessor target",
      `const [el] = createSignal<HTMLElement>(); createPositionToElement(el, () => ({ x: 0, y: 0 }));`,
    ],
  ];

  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );

  it("createMousePosition with an accessor target reads the server's fallback, then tracks the mouse", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [el, setEl] = createSignal<HTMLElement>();
  const pos = createMousePosition(el, { initialValue: { x: 1, y: 2 } });`,
        body: `<div id="area" ref={setEl}>area</div><b id="value">{pos.x},{pos.y}</b>`,
        inspect: container => {
          expect(container.querySelector("#value")!.textContent).toBe("1,2");
          const area = container.querySelector("#area")!;
          area.dispatchEvent(
            new MouseEvent("mousemove", { clientX: 7, clientY: 9, bubbles: true }),
          );
          flush();
          expect(container.querySelector("#value")!.textContent).not.toBe("1,2");
        },
      },
      import.meta.dirname,
    ));
});
