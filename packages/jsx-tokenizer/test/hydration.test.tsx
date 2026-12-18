import { describe, it, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// The tokenizer creates no reactive nodes of its own beyond resolveTokens' two memos, which run on
// both sides. Rendering token fallbacks is only hydration-safe through `children()` (see the
// README): inserting `tokens()` directly renders them under different owners on the server and
// the client (#1181).
const imports = `import { children } from "solid-js";
import { createTokenizer, createToken, createObjectToken, resolveTokens } from "@solid-primitives/jsx-tokenizer";
const T = createTokenizer<string>();
const Tok = createToken(T, (p: { v: string }) => p.v, p => <span class="tok">{p.v}</span>);
const ObjTok = createObjectToken(T, (p: { v: string }) => p.v);`;

describe("jsx-tokenizer hydration", () => {
  it("rendering token data keeps later siblings hydrating", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const tokens = resolveTokens(T, () => <><Tok v="a" /><ObjTok v="b" /></>);`,
        body: `<b id="value">{tokens().map(t => t.data).join(",")}</b>`,
        inspect: container => {
          expect(container.querySelector("#value")!.textContent).toBe("a,b");
        },
      },
      import.meta.dirname,
    ));

  it.each([
    ["tokens", 'resolveTokens(T, () => <><Tok v="a" /><Tok v="b" /></>)'],
    [
      "tokens and JSX elements",
      'resolveTokens(T, () => <><Tok v="a" /><i class="tok">b</i></>, { includeJSXElements: true })',
    ],
  ])("rendering %s through children() keeps later siblings hydrating", (_, resolve) =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const tokens = ${resolve};
  const els = children(() => tokens());`,
        body: `<div id="value">{els()}</div>`,
        inspect: container => {
          expect(container.querySelectorAll("#value .tok")).toHaveLength(2);
        },
      },
      import.meta.dirname,
    ),
  );
});
