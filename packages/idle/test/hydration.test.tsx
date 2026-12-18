import { describe, it, expect } from "vitest";
import { flush } from "solid-js";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
} from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import { createIdleTimer } from "@solid-primitives/idle";`;

// The server returns a stub; the client's start-on-mount callback is transparent, so it takes no
// hydration id (#1181).
const cases: [string, string][] = [
  ["createIdleTimer()", `createIdleTimer();`],
  ["createIdleTimer({ startManually: true })", `createIdleTimer({ startManually: true });`],
];

describe("idle hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// The server renders "active, not prompted", and so must the hydrating client. The timer started on
// mount then updates the rendered (hydrated, not detached) state. The harness's
// `expectPrimitiveHydrates` disposes the tree right after `inspect`, so this uses a raw round trip.
describe("idle hydration: values read during render", () => {
  it("isIdle and isPrompted read false while hydrating, then update", async () => {
    const result = await renderHydrationRoundTrip(
      `import { untrack } from "solid-js";
${imports}
export default function App() {
  const timer = createIdleTimer({ idleTimeout: 10, promptTimeout: 10 });
  (globalThis as any).__idle = [untrack(timer.isIdle), untrack(timer.isPrompted)];
  return (
    <div>
      <b id="idle">{String(timer.isIdle())}</b>
      <b id="prompted">{String(timer.isPrompted())}</b>
      <p id="sib">after</p>
    </div>
  );
}`,
      import.meta.dirname,
    );
    try {
      const hydrating = (globalThis as any).__idle;
      delete (globalThis as any).__idle;
      expect(result.consoleMessages).toEqual([]);
      expect(hydrating).toEqual([false, false]);
      expect(result.container.querySelector("#idle")!.textContent).toBe("false");
      expect(result.container.querySelector("#prompted")!.textContent).toBe("false");
      await wait(60);
      flush();
      expect(result.container.querySelector("#idle")!.textContent).toBe("true");
    } finally {
      result.cleanup();
    }
  });
});
