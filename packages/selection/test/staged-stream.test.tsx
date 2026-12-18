import { afterEach, describe, expect, it } from "vitest";
import { affects, createRoot } from "solid-js";
import { createSelection } from "../src/index.ts";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";

let input: HTMLInputElement | undefined;
afterEach(() => {
  input?.remove();
  input = undefined;
});

// The selection's start offset, read by an interactive shell and two streamed boundaries,
// against a real, staged stream (scripts/test-utils/reader-scenario.ts). The user selects text in
// the shell while both boundaries are pending. Tracked reads hold the invariant. A boundary
// component that also reads the value untracked in its body (setup) makes Solid discard the
// claimed server DOM and render that boundary again, silently, with the right values (pinned;
// see #1199).
const check = async (report: ReaderReport, setupRead: boolean) => {
  if (!setupRead) return expectInvariant(report, { server: "NaN", live: "1" });
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe("1");
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, "NaN"]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe("1");
  }
};

describe("selection hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false])
    it(`createSelection (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createSelection } from "@solid-primitives/selection";`,
          setup: `const [selection] = createSelection();
  const read = () => String(selection()[1]);
  const makeLateRead = () => read;`,
          setupRead,
          makeLive: () => {
            input = document.createElement("input");
            input.value = "hello";
            document.body.appendChild(input);
            input.focus();
            input.setSelectionRange(1, 3);
            input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
          },
        },
        import.meta.dirname,
      );
      await check(report, setupRead);
    });

  it("createSelection accessor is a real Solid source accepted by affects()", () => {
    createRoot(dispose => {
      const [selection] = createSelection();
      expect(() => affects(selection)).not.toThrow();
      dispose();
    });
  });
});
