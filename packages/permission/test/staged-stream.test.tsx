import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { affects, createRoot, flush } from "solid-js";
import { createPermission } from "../src/index.ts";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";

let pendingResolvers: ((s: unknown) => void)[] = [];
const makeStatus = (state: PermissionState) => ({
  state,
  addEventListener() {},
  removeEventListener() {},
});
const hadPermissions = "permissions" in navigator;
const originalPermissions = (navigator as any).permissions;

beforeAll(() => {
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: {
      query: () => ({
        then(cb: (s: unknown) => void) {
          pendingResolvers.push(cb);
          return { catch() {} };
        },
      }),
    },
  });
});
beforeEach(() => {
  pendingResolvers = [];
});
afterAll(() => {
  if (hadPermissions)
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: originalPermissions,
    });
  else delete (navigator as any).permissions;
});

const grantAll = () => {
  for (const resolve of pendingResolvers.splice(0)) resolve(makeStatus("granted"));
  flush();
};

const check = async (report: ReaderReport, setupRead: boolean) => {
  if (!setupRead) return expectInvariant(report, { server: "unknown", live: "granted" });
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe("granted");
  expect(report.shell.clickWhilePending).toBe("granted");
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, "unknown"]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe("granted");
  }
  expect(report.final).toEqual({
    shell: "granted",
    a: "granted",
    b: "granted",
    click: "granted",
  });
};

describe("permission hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false]) {
    it(`createPermission read by shell and both boundaries (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createPermission } from "@solid-primitives/permission";`,
          setup: `const perm = createPermission("microphone");
  const read = perm;
  const makeLateRead = () => perm;`,
          setupRead,
          makeLive: grantAll,
        },
        import.meta.dirname,
      );
      await check(report, setupRead);
    });
  }

  it("createPermission accessor is a real Solid source accepted by affects()", () => {
    createRoot(dispose => {
      const state = createPermission("microphone");
      expect(() => affects(state)).not.toThrow();
      dispose();
    });
  });
});
