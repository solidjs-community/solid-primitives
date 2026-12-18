import { describe, it } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import { createSignal } from "solid-js";
import { createScriptLoader } from "@solid-primitives/script-loader";`;

// The server returns undefined and creates no reactive nodes; the client's render effect is
// transparent, so later siblings keep their hydration ids (#1181). Every src shape takes a
// different branch of the effect (textContent vs src, string vs accessor).
const cases: [string, string][] = [
  ["inline-code string src", `createScriptLoader({ src: "void 0" });`],
  [
    "URL string src",
    `createScriptLoader({ src: "https://example.invalid/script.js", type: "text/x-inert" });`,
  ],
  [
    "accessor src with an event handler",
    `const [src] = createSignal("void 0"); createScriptLoader({ src, onLoad: () => {} });`,
  ],
];

describe("script-loader hydration", () => {
  it.each(cases)("createScriptLoader with %s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});
