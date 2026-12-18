import { describe, it, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import { untrack } from "solid-js";
import { createTween } from "@solid-primitives/tween";`;

// The server returns the target itself; the client's animation effect is transparent, so it takes
// no hydration id (#1181). The tweened value starts at the target on both sides.
describe("tween hydration", () => {
  it.each([
    ["default options", `{}`],
    ["custom duration and easing", `{ duration: 500, ease: (t: number) => t * t }`],
  ])("createTween with %s keeps later siblings hydrating", (_, options) =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const tweened = createTween(() => 5, ${options});
  (globalThis as any).__tween = untrack(tweened);`,
        body: `<b id="value">{tweened()}</b>`,
        inspect: container => {
          const hydrating = (globalThis as any).__tween;
          delete (globalThis as any).__tween;
          expect(hydrating).toBe(5);
          expect(container.querySelector("#value")!.textContent).toBe("5");
        },
      },
      import.meta.dirname,
    ),
  );
});
