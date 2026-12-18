import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";
import { resetConnection, setOnline } from "./setup.ts";

// The server can't know the client's network state: it renders `online` as true and the Network
// Information fields as undefined. setup.ts stubs `navigator.connection` (4g, 50ms rtt, 10Mbit/s);
// go offline too, so every field the client reads differs from the server's. Tests share a
// worker (isolate: false), so restore the defaults afterwards.
beforeAll(() => {
  resetConnection();
  setOnline(false);
});
afterAll(() => setOnline(true));

const SERVER_TEXT = "true,undefined,undefined,undefined";
const CLIENT_TEXT = "false,4g,50,10";

describe("connectivity hydration", () => {
  it.each(["createNetworkInformation", "useNetworkInformation"])(
    "%s reads the server's value while hydrating, then the live one",
    fn =>
      expectPrimitiveHydrates(
        {
          imports: `import { untrack } from "solid-js";
import { ${fn} } from "@solid-primitives/connectivity";`,
          setup: `const n = ${fn}();
  const text = () => \`\${n.online()},\${n.effectiveType()},\${n.rtt()},\${n.downlink()}\`;
  (globalThis as any).__networkHydrating = untrack(text);`,
          body: `<b id="v">{text()}</b>`,
          inspect: container => {
            const hydrating = (globalThis as any).__networkHydrating;
            delete (globalThis as any).__networkHydrating;
            expect(hydrating).toBe(SERVER_TEXT);
            expect(container.querySelector("#v")!.textContent).toBe(CLIENT_TEXT);
          },
        },
        import.meta.dirname,
      ),
  );
});
