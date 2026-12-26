import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { affects, createRoot, flush, refresh } from "solid-js";
import { createDevices, createMicrophones } from "../src/index.ts";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";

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
      if (setupRead) pinSetupRead(report, "3");
      else await expectInvariant(report, { server: "0", live: "3" });
    });
  }

  // Structural branching: <For each={devices()}> transitions from server fallback to live items
  // in both the shell and streamed boundaries without breaking sibling hydration.
  it("<For each={createDevices()}> hydrates cleanly across shell and streamed boundaries", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, For, Loading } from "solid-js";
import { createDevices } from "@solid-primitives/devices";
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
g.__sibs = {};
function List(props: { id: string; devices: ReturnType<typeof createDevices> }) {
  return (
    <section id={props.id}>
      <ul>
        <For each={props.devices()} fallback={<li class="empty">none</li>}>
          {d => <li class="dev">{d.label}</li>}
        </For>
      </ul>
      <p id={"sib-" + props.id} ref={el => (g.__sibs[props.id] = el)}>after</p>
    </section>
  );
}
export default function App() {
  const devices = createDevices();
  const a = createMemo(async () => wait(30, "A"));
  const b = createMemo(async () => wait(300, "B"));
  return (
    <div>
      <List id="shell" devices={devices} />
      <Loading fallback={<i>a…</i>}><i>{a()}</i><List id="a" devices={devices} /></Loading>
      <Loading fallback={<i>b…</i>}><i>{b()}</i><List id="b" devices={devices} /></Loading>
    </div>
  );
}`,
      import.meta.dirname,
    );
    const g = globalThis as any;
    expect(stream.chunks.length).toBe(4);
    await stream.hydrateShell();
    try {
      const shellSib = document.getElementById("sib-shell");
      expect(g.__sibs.shell).toBe(shellSib);
      await makeLive();
      flush();
      expect([...stream.container.querySelectorAll("#shell .dev")].map(n => n.textContent)).toEqual(
        ["audioinput", "audiooutput", "videoinput"],
      );

      for (const name of ["a", "b"] as const) {
        let serverSib: Element | null = null;
        await stream.deliver(() => (serverSib = document.getElementById(`sib-${name}`)));
        flush();
        expect(g.__sibs[name]).toBe(serverSib);
        expect(
          [...stream.container.querySelectorAll(`#${name} .dev`)].map(n => n.textContent),
        ).toEqual(["audioinput", "audiooutput", "videoinput"]);
      }
      expect(stream.consoleMessages).toEqual([]);
    } finally {
      delete g.__sibs;
      stream.cleanup();
    }
  });

  it("createDevices and createMicrophones return real Solid sources accepted by affects() and refresh()", async () => {
    let dispose!: () => void;
    const [devices, mics] = createRoot(d => {
      dispose = d;
      return [createDevices(), createMicrophones()] as const;
    });
    try {
      expect(() => affects(devices)).not.toThrow();
      expect(() => affects(mics)).not.toThrow();
      await expect(refresh(devices)).resolves.toBeDefined();
      await expect(refresh(mics)).resolves.toBeDefined();
    } finally {
      dispose();
    }
  });
});
