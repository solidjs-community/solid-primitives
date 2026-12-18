import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { resetConnection, setOnline } from "./setup.ts";

beforeAll(() => {
  resetConnection();
  setOnline(false);
});
afterAll(() => setOnline(true));

// Served to an interactive shell and two streamed boundaries, against a real, staged stream
// (scripts/test-utils/reader-scenario.ts). Tracked reads hold the invariant. A boundary
// component that also reads the value untracked in its body (setup) makes Solid discard the
// claimed server DOM and render that boundary again, silently, with the right values (pinned;
// see #1199).
const check = async (report: ReaderReport, setupRead: boolean) => {
  if (!setupRead) return expectInvariant(report, { server: "true", live: "false" });
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe("false");
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, "true"]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe("false");
  }
};

describe("hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false]) {
    it(`createNetworkInformation (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createNetworkInformation } from "@solid-primitives/connectivity";`,
          setup: `const n = createNetworkInformation();
  const read = n.online;
  const makeLateRead = () => n.online;`,
          setupRead,
        },
        import.meta.dirname,
      );
      await check(report, setupRead);
    });

    it(`useNetworkInformation singleton per boundary (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { useNetworkInformation } from "@solid-primitives/connectivity";`,
          setup: `const read = useNetworkInformation().online;
  const makeLateRead = () => useNetworkInformation().online;`,
          setupRead,
        },
        import.meta.dirname,
      );
      await expectInvariant(report, { server: "true", live: "false" });
    });
  }
});
