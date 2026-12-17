import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// A request URL never carries the #hash, so the server renders the location without it. Put one
// in the client URL; tests share a worker (isolate: false), so restore the URL afterwards.
const originalHref = location.href;
const serverHref = new URL("/?q=1", location.origin).href;
beforeAll(() => history.replaceState(null, "", "/?q=1#sec"));
afterAll(() => history.replaceState(null, "", originalHref));

const read = `\`\${state.hash}|\${state.href}\``;
const SERVER_TEXT = `|${serverHref}`;
const CLIENT_TEXT = `#sec|${serverHref}#sec`;

const inspect = (container: HTMLElement) => {
  const hydrating = (globalThis as any).__locationHydrating;
  delete (globalThis as any).__locationHydrating;
  expect(hydrating).toBe(SERVER_TEXT);
  expect(container.querySelector("#v")!.textContent).toBe(CLIENT_TEXT);
};

// Solid doesn't patch text that differs while hydrating: a read made while hydrating returns the
// hash-less location, and the reader re-runs with the live one once hydration ends (#1181).
describe("url hydration: the location's #hash", () => {
  it("createLocationState reads the server's value while hydrating, then the live one", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { untrack } from "solid-js";
import { createLocationState } from "@solid-primitives/url";`,
        setup: `const [state] = createLocationState(${JSON.stringify(serverHref)});
  (globalThis as any).__locationHydrating = untrack(() => ${read});`,
        body: `<b id="v">{${read}}</b>`,
        inspect,
      },
      import.meta.dirname,
    ));

  it("useSharedLocationState reads the server's value while hydrating, then the live one", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { untrack } from "solid-js";
import { setLocationFallback, useSharedLocationState } from "@solid-primitives/url";
setLocationFallback(${JSON.stringify(serverHref)});`,
        setup: `const [state] = useSharedLocationState();
  (globalThis as any).__locationHydrating = untrack(() => ${read});`,
        body: `<b id="v">{${read}}</b>`,
        inspect,
      },
      import.meta.dirname,
    ));

  // Created outside hydration (a module-level root), reads made while hydrating must still
  // return the server's value, and re-run afterwards.
  it("a module-level createLocationState reads the server's value while hydrating", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { createRoot, untrack } from "solid-js";
import { createLocationState } from "@solid-primitives/url";
const [state] = createRoot(() => createLocationState(${JSON.stringify(serverHref)}));`,
        setup: `(globalThis as any).__locationHydrating = untrack(() => ${read});`,
        body: `<b id="v">{${read}}</b>`,
        inspect,
      },
      import.meta.dirname,
    ));
});
