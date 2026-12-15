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

// #1199 acceptance case, expected to fail for now (GabbeV, #1183): network information created
// before hydrate() (in a module-level root) is an already-live source. Offline, the server
// rendered `true`; the hydrating read returns `false`, which Solid doesn't patch into the text,
// and no later write replays it.
describe("connectivity: created before hydrate()", () => {
  it.fails("#1199: an offline module-level createNetworkInformation", async () => {
    const { renderHydrationRoundTrip } =
      await import("../../../scripts/test-utils/hydration-harness.ts");
    const { flush } = await import("solid-js");
    const g = globalThis as any;
    setOnline(false);
    const r = await renderHydrationRoundTrip(
      `import { createRoot } from "solid-js";
import { createNetworkInformation } from "@solid-primitives/connectivity";
const network = createRoot(d => { (globalThis as any).__disposeNetwork = d; return createNetworkInformation(); });
export default function App() {
  return <b>{String(network.online())}</b>;
}`,
      import.meta.dirname,
    );
    try {
      flush();
      expect(r.consoleMessages).toEqual([]);
      expect(r.container.textContent).toBe("false");
    } finally {
      r.cleanup();
      g.__disposeNetwork?.();
      delete g.__disposeNetwork;
      setOnline(false);
    }
  });
});
