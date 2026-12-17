import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runReaderScenario } from "../../../scripts/test-utils/reader-scenario.ts";

// jsdom has no navigator.vibrate, which would keep the client on the same unsupported path as the
// server. Stub it to cover supporting devices (Android); vitest runs files in one worker
// (isolate: false), so remove it again afterwards.
const hadVibrate = "vibrate" in navigator;
const originalVibrate = (navigator as any).vibrate;
beforeAll(() => {
  Object.defineProperty(navigator, "vibrate", { configurable: true, value: () => true });
});
afterAll(() => {
  if (hadVibrate)
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: originalVibrate });
  else delete (navigator as any).vibrate;
});

// `supported`, read by an interactive shell and two streamed boundaries, against a real, staged
// stream (scripts/test-utils/reader-scenario.ts). The server renders `false`; the client's value
// is `true` from the start and never changes, so a reader served the server's `false` has
// nothing to re-run it but the end of the page's hydration, which waits for every streamed
// boundary. Each boundary claims with `false`; reads outside a claim (the shell's click handler
// while both boundaries are pending) get `true`. The shell's text and `a`'s stay `false` until
// the page settles, when every reader switches. Pinned until a reader can learn that its own
// claim ended (#1199); it is the same whether the boundaries share the shell's primitive or
// create their own.
describe("vibrate hydration value invariant (staged stream)", () => {
  const variants: [string, string][] = [
    ["createVibrate, shared", `() => read`],
    [
      "createPulse, created in each boundary",
      `() => { const own = createPulse(2); return () => own.supported; }`,
    ],
  ];
  for (const [name, makeLateRead] of variants)
    for (const setupRead of [true, false])
      it(`pinned: ${name} (setup read: ${setupRead})`, async () => {
        const report = await runReaderScenario(
          {
            module: `import { createVibrate, createPulse } from "@solid-primitives/vibrate";`,
            setup: `const v = createVibrate(200);
  const read = () => v.supported;
  const makeLateRead = ${makeLateRead};`,
            setupRead,
          },
          import.meta.dirname,
        );
        expect(report.serverText).toBe("false");
        expect(report.consoleMessages).toEqual([]);
        expect(report.shell).toEqual({
          reusedServerNode: true,
          textWhilePending: "false",
          clickWhilePending: "true",
        });
        for (const name of ["a", "b"] as const) {
          expect(report[name].reusedServerNode).toBe(true);
          expect(report[name].reads[0]).toEqual([true, "false"]);
          if (setupRead) expect(report[name].setupRead).toEqual([true, "false"]);
        }
        expect(report.a.textAfterResume).toBe("false");
        expect(report.b.textAfterResume).toBe("true");
        expect(report.final).toEqual({ shell: "true", a: "true", b: "true", click: "true" });
      });
});
