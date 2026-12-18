import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// jsdom has no Fullscreen API: stub what a browser reports when nothing is fullscreen. Vitest runs
// files in one worker (isolate: false), so restore the previous descriptors afterwards.
const keys = ["fullscreenElement", "exitFullscreen"] as const;
const originals = keys.map(key => Object.getOwnPropertyDescriptor(document, key));
beforeAll(() => {
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => null });
  Object.defineProperty(document, "exitFullscreen", {
    configurable: true,
    writable: true,
    value: () => Promise.resolve(),
  });
});
afterAll(() => {
  keys.forEach((key, i) => {
    const original = originals[i];
    if (original) Object.defineProperty(document, key, original);
    else delete (document as any)[key];
  });
});

const imports = `import { isServer } from "@solidjs/web";
import { createFullscreen, fullscreen } from "@solid-primitives/fullscreen";`;

// The server returns stubs and creates no reactive nodes; the client's effect that follows an
// accessor ref is transparent (#1181).
const cases: [string, string][] = [
  [
    "createFullscreen(element)",
    `createFullscreen(isServer ? ({} as HTMLElement) : document.createElement("div"));`,
  ],
  ["createFullscreen(accessor)", `createFullscreen(() => undefined);`],
  [
    "createFullscreen(accessor, options)",
    `createFullscreen(() => undefined, { navigationUI: "hide", exitOnCleanup: false });`,
  ],
  ["fullscreen (ref factory)", `fullscreen();`],
];

describe("fullscreen hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );

  it("isActive reads false with a signal ref, as on the server", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { Show, createSignal } from "solid-js";\nimport { createFullscreen } from "@solid-primitives/fullscreen";`,
        setup: `const [el, setEl] = createSignal<HTMLElement>();
  const { isActive } = createFullscreen(el);`,
        body: `<div ref={setEl}>target</div>
      <Show when={isActive()} fallback={<b id="value">inactive</b>}><b id="value">active</b></Show>`,
        inspect: container => {
          expect(container.querySelector("#value")!.textContent).toBe("inactive");
        },
      },
      import.meta.dirname,
    ));
});
