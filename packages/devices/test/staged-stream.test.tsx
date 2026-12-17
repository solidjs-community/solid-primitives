import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";

// jsdom has no navigator.mediaDevices. The stub reports one device, then three after a
// `devicechange`; vitest runs files in one worker (isolate: false), so restore it after.
const device = (kind: MediaDeviceKind, id = kind) =>
  ({ deviceId: id, groupId: "g", kind, label: id, toJSON: () => ({}) }) as MediaDeviceInfo;
let current: MediaDeviceInfo[] = [];
const listeners = new Set<() => void>();
const original = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
beforeEach(() => {
  current = [device("audioinput")];
});
beforeAll(() => {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      enumerateDevices: () => Promise.resolve(current),
      addEventListener: (_: string, cb: () => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
    },
  });
});
afterAll(() => {
  if (original) Object.defineProperty(navigator, "mediaDevices", original);
  else delete (navigator as any).mediaDevices;
});

// Plug in two more devices once the shell hydrated, so the live list differs from what the
// enumeration during hydration returned.
const makeLive = async () => {
  current = [device("audioinput"), device("audiooutput"), device("videoinput")];
  listeners.forEach(cb => cb());
  await new Promise(resolve => setTimeout(resolve, 0));
};

// Served to an interactive shell and two streamed boundaries, against a real, staged stream
// (scripts/test-utils/reader-scenario.ts). Tracked reads hold the invariant: the shell sees the
// live list while both boundaries are pending, and each boundary claims with the server's empty
// list. A boundary component that also reads a list created outside it untracked in its body
// (setup) makes Solid discard the claimed server DOM and render that boundary again, silently,
// with the right values (pinned; see #1199). A list created in the boundary itself holds it.
const pinSetupRead = (report: ReaderReport, live: string) => {
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe(live);
  expect(report.shell.clickWhilePending).toBe(live);
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, "0"]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe(live);
  }
  expect(report.final).toEqual({ shell: live, a: live, b: live, click: live });
};

const shared = (create: string) => `const list = ${create}();
  const read = () => list().length;
  const makeLateRead = () => read;`;

describe("devices hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false]) {
    it(`createDevices read by the shell and both boundaries (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createDevices } from "@solid-primitives/devices";`,
          setup: shared("createDevices"),
          setupRead,
          makeLive,
        },
        import.meta.dirname,
      );
      if (setupRead) pinSetupRead(report, "3");
      else await expectInvariant(report, { server: "0", live: "3" });
    });

    // The microphone list is already live once enumerateDevices() resolves during hydration; no
    // later change is needed for the shell to pick it up.
    it(`createMicrophones read by the shell and both boundaries (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createMicrophones } from "@solid-primitives/devices";`,
          setup: shared("createMicrophones"),
          setupRead,
        },
        import.meta.dirname,
      );
      if (setupRead) pinSetupRead(report, "1");
      else await expectInvariant(report, { server: "0", live: "1" });
    });

    // A list created inside each boundary, whose enumeration starts during that boundary's claim.
    it(`createDevices created in each boundary (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createDevices } from "@solid-primitives/devices";`,
          setup: `const list = createDevices();
  const read = () => list().length;
  const makeLateRead = () => {
    const own = createDevices();
    return () => own().length;
  };`,
          setupRead,
          makeLive,
        },
        import.meta.dirname,
      );
      await expectInvariant(report, { server: "0", live: "3" });
    });
  }
});

// A list created in a module-level root and enumerated before hydration, which never changes
// afterwards: a reader that claimed with the server's empty list has nothing to re-run it but the
// end of the page's hydration, which waits for every streamed boundary. The shell's text and
// `a`'s stay "0" while `b` is pending (the click handler, run outside hydration, reads the live
// list). Pinned until a reader can learn that its own claim ended (#1199).
it("pinned: a list enumerated before hydration that never changes", async () => {
  const report = await runReaderScenario(
    {
      module: `import { createRoot } from "solid-js";
import { createDevices } from "@solid-primitives/devices";
const list = createRoot(() => createDevices());
await new Promise(resolve => setTimeout(resolve, 5));`,
      setup: `const read = () => list().length;
  const makeLateRead = () => read;`,
      setupRead: false,
    },
    import.meta.dirname,
  );
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell).toEqual({
    reusedServerNode: true,
    textWhilePending: "0",
    clickWhilePending: "1",
  });
  for (const name of ["a", "b"] as const) {
    expect(report[name].reusedServerNode).toBe(true);
    expect(report[name].reads[0]).toEqual([true, "0"]);
  }
  expect(report.a.textAfterResume).toBe("0");
  expect(report.b.textAfterResume).toBe("1");
  expect(report.final).toEqual({ shell: "1", a: "1", b: "1", click: "1" });
});
