import { describe, it, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import { createSignal } from "solid-js";
import { createPostMessage } from "@solid-primitives/post-message";`;

// The server returns inert stubs and creates no reactive nodes; the client's attach effect is
// transparent, so later siblings keep their hydration ids (#1181).
const cases: [string, string][] = [
  [
    "an accessor target",
    `const [t] = createSignal<HTMLIFrameElement>(); createPostMessage({ target: t, allowedOrigins: ["*"] });`,
  ],
  ["a null target", `createPostMessage({ target: null, allowedOrigins: ["*"] });`],
  [
    "a window target",
    `createPostMessage({ target: typeof window === "undefined" ? null : window, allowedOrigins: ["*"] });`,
  ],
];

describe("post-message hydration", () => {
  it.each(cases)("createPostMessage with %s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );

  it("message reads undefined while hydrating, as on the server", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const { message } = createPostMessage<string>({ target: null, allowedOrigins: ["*"] });`,
        body: `<b id="value">{message() ?? "none"}</b>`,
        inspect: container => {
          expect(container.querySelector("#value")!.textContent).toBe("none");
        },
      },
      import.meta.dirname,
    ));
});
