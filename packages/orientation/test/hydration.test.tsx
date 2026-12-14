import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// The server can't know the device's orientation, so it renders the defaults (0,
// "portrait-primary"). Stub a landscape screen so the client's live value differs. Tests share a
// worker (isolate: false), so restore the previous descriptor afterwards.
const descriptor = Object.getOwnPropertyDescriptor(screen, "orientation");
beforeAll(() => {
  const orientation = Object.assign(new EventTarget(), { angle: 90, type: "landscape-primary" });
  Object.defineProperty(screen, "orientation", { get: () => orientation, configurable: true });
});
afterAll(() => {
  if (descriptor) Object.defineProperty(screen, "orientation", descriptor);
  else delete (screen as any).orientation;
});

const imports = `import { untrack } from "solid-js";
import { createOrientation } from "@solid-primitives/orientation";`;

describe("orientation hydration", () => {
  it("createOrientation keeps later siblings hydrating", () =>
    expectPrimitiveHydrates({ imports, setup: `createOrientation();` }, import.meta.dirname));

  // Solid doesn't patch text that differs while hydrating: the client must read the server's
  // defaults until hydration settles, then render the live orientation.
  it("createOrientation reads the server's value while hydrating, then the live one", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const { angle, type } = createOrientation();
  (globalThis as any).__orientationHydrating = untrack(() => \`\${angle()},\${type()}\`);`,
        body: `<b id="v">{\`\${angle()},\${type()}\`}</b>`,
        inspect: container => {
          const hydrating = (globalThis as any).__orientationHydrating;
          delete (globalThis as any).__orientationHydrating;
          expect(hydrating).toBe("0,portrait-primary");
          expect(container.querySelector("#v")!.textContent).toBe("90,landscape-primary");
        },
      },
      import.meta.dirname,
    ));

  // Created outside hydration (a module-level root), `createHydrationSettled()` is always true:
  // reads made while hydrating must still return the server's value, and re-run afterwards.
  it("a module-level createOrientation reads the server's value while hydrating", () =>
    expectPrimitiveHydrates(
      {
        imports: `${imports}
import { createRoot } from "solid-js";
const { angle, type } = createRoot(() => createOrientation());`,
        setup: `(globalThis as any).__orientationHydrating = untrack(() => \`\${angle()},\${type()}\`);`,
        body: `<b id="v">{\`\${angle()},\${type()}\`}</b>`,
        inspect: container => {
          const hydrating = (globalThis as any).__orientationHydrating;
          delete (globalThis as any).__orientationHydrating;
          expect(hydrating).toBe("0,portrait-primary");
          expect(container.querySelector("#v")!.textContent).toBe("90,landscape-primary");
        },
      },
      import.meta.dirname,
    ));
});
