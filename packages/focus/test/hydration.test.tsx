import { afterEach, describe, it, expect } from "vitest";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";

// createRovingScope and createFocusSignal create no reactive nodes on the server; on the client
// their effects are transparent, so hydration ids of later elements line up (#1181).
const imports = `import { createSignal, untrack } from "solid-js";
import { createFocusSignal, createRovingScope } from "@solid-primitives/focus";`;

const cases: [string, string, string?][] = [
  [
    "createRovingScope with a ref signal",
    `const [el, setEl] = createSignal<HTMLElement>();
  createRovingScope(el, { selector: "button" });`,
    `<div ref={setEl}><button>a</button><button>b</button></div>`,
  ],
  [
    "createRovingScope with reactive options",
    `const [el, setEl] = createSignal<HTMLElement>();
  createRovingScope(el, { selector: () => "button", skipDisabled: () => true });`,
    `<div ref={setEl}><button>a</button></div>`,
  ],
  [
    "createFocusSignal with a ref signal",
    `const [el, setEl] = createSignal<HTMLElement>();
  createFocusSignal(el);`,
    `<input ref={setEl} />`,
  ],
  ["createFocusSignal with a falsy target", `createFocusSignal(undefined);`],
];

describe("focus hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup, body) =>
    expectPrimitiveHydrates({ imports, setup, body }, import.meta.dirname),
  );
});

describe("focus hydration: values read during render", () => {
  // The server has no active item; while hydrating the client must render the same, then expose
  // the scope's active item once the claim has finished.
  it("createRovingScope's active reads undefined while hydrating, then the active item", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [el, setEl] = createSignal<HTMLElement>();
  const scope = createRovingScope(el, { selector: "button" });
  (globalThis as any).__rovingHydrating = untrack(scope.active);
  (globalThis as any).__rovingScope = scope;`,
        body: `<div ref={setEl}><button id="a">a</button><button id="b">b</button></div>
      <b id="active">{scope.active()?.id ?? "none"}</b>`,
        inspect: container => {
          const g = globalThis as any;
          const hydrating = g.__rovingHydrating;
          const scope = g.__rovingScope;
          delete g.__rovingHydrating;
          delete g.__rovingScope;
          expect(hydrating).toBeUndefined();
          expect(scope.active()?.id).toBe("a");
          expect(scope.items().length).toBe(2);
          expect(container.querySelector("#active")!.textContent).toBe("a");
          expect(container.querySelector("#a")!.getAttribute("tabindex")).toBe("0");
        },
      },
      import.meta.dirname,
    ));

  // The server rendered `false`. An input the user focused before hydration must still read
  // `false` while hydrating, then report its focus once the claim has finished.
  it("createFocusSignal reads false while hydrating, then the live focus state", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `if (typeof document !== "undefined") document.querySelector<HTMLElement>("#focus-target")?.focus();
  const [el, setEl] = createSignal<HTMLElement>();
  const isFocused = createFocusSignal(el);
  (globalThis as any).__focusHydrating = untrack(isFocused);
  (globalThis as any).__focusSignal = isFocused;`,
        body: `<input id="focus-target" ref={setEl} /><b id="focused">{String(isFocused())}</b>`,
        inspect: container => {
          const g = globalThis as any;
          const hydrating = g.__focusHydrating;
          const isFocused = g.__focusSignal as () => boolean;
          delete g.__focusHydrating;
          delete g.__focusSignal;
          expect(hydrating).toBe(false);
          expect(isFocused()).toBe(true);
          expect(container.querySelector("#focused")!.textContent).toBe("true");
        },
      },
      import.meta.dirname,
    ));
});

describe("createPressKeepsFocus hydration", () => {
  let result: HydrationRoundTripResult | undefined;

  afterEach(() => {
    result?.cleanup();
    result = undefined;
  });

  it("hydrates when used as a ref and attaches the listeners", async () => {
    result = await renderHydrationRoundTrip(
      `
import { createPressKeepsFocus } from "@solid-primitives/focus";

export default function App() {
  return <><div id="bar" ref={createPressKeepsFocus({ onlyWhenFocused: false })}><button id="bold">B</button></div><p ref={el => { el.dataset.bound = "yes"; }}>after</p></>;
}
`,
      import.meta.dirname,
    );
    expect(result.consoleMessages).toEqual([]);
    result.serverNodes.forEach((node, index) => {
      expect(result!.container.childNodes[index]).toBe(node);
    });
    expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");

    const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    result.container.querySelector("#bold")!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
