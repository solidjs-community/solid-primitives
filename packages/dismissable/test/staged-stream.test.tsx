import { describe, expect, it } from "vitest";
import { flush } from "solid-js";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";

// `isTop()` read by an interactive shell and two streamed boundaries, against a real, staged
// stream (scripts/test-utils/reader-scenario.ts). The server stub renders `false`; the shell's
// layer registers once the shell has hydrated, so the live value is `true` while both boundaries
// are pending. Tracked reads hold the invariant. A boundary component that also reads the value
// untracked in its body (setup) makes Solid discard the claimed server DOM and render that
// boundary again, silently, with the right values (pinned; see #1199).
const check = async (report: ReaderReport, setupRead: boolean) => {
  if (!setupRead) return expectInvariant(report, { server: "false", live: "true" });
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe("true");
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, "false"]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe("true");
  }
};

const layerElement = `typeof document === "undefined" ? undefined : document.body.appendChild(document.createElement("div"))`;

describe("dismissable hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false]) {
    it(`createDismissableLayer (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createDismissableLayer } from "@solid-primitives/dismissable";`,
          setup: `const el = ${layerElement};
  const layer = createDismissableLayer({ ref: () => el, onDismiss: () => {} });
  const read = () => String(layer.isTop());
  const makeLateRead = () => read;`,
          setupRead,
        },
        import.meta.dirname,
      );
      try {
        await check(report, setupRead);
      } finally {
        document.body.querySelectorAll(":scope > div:empty").forEach(el => el.remove());
      }
    });

    // A layer created inside a streamed boundary registers once its boundary resumed. Its reader
    // claimed with the server's `false` and must see the layer on top then, without waiting for
    // the later boundary (whose own layer then goes on top).
    it(`a layer created in each boundary reports itself on top once it resumed (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createDismissableLayer } from "@solid-primitives/dismissable";`,
          setup: `const read = () => "shell";
  const makeLateRead = () => {
    const el = ${layerElement};
    const layer = createDismissableLayer({ ref: () => el, onDismiss: () => {} });
    return () => String(layer.isTop());
  };`,
          setupRead,
        },
        import.meta.dirname,
      );
      try {
        expect(report.consoleMessages).toEqual([]);
        for (const name of ["a", "b"] as const) {
          expect(report[name].reusedServerNode).toBe(true);
          if (setupRead) expect(report[name].setupRead).toEqual([true, "false"]);
          expect(report[name].reads[0]).toEqual([true, "false"]);
          expect(report[name].textAfterResume).toBe("true");
        }
        expect(report.final).toEqual({ shell: "shell", a: "false", b: "true", click: "shell" });
      } finally {
        document.body.querySelectorAll(":scope > div:empty").forEach(el => el.remove());
      }
    });
  }

  // Structural branching: <Show when={layer.isTop()}> transitions from server fallback to active
  // in both the shell and streamed boundaries without shifting sibling hydration keys.
  it("<Show when={layer.isTop()}> hydrates cleanly across shell and streamed boundaries", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, Loading, Show } from "solid-js";
import { createDismissableLayer } from "@solid-primitives/dismissable";
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
g.__sibs = {};
function Layer(props: { id: string }) {
  const el = ${layerElement};
  const layer = createDismissableLayer({ ref: () => el, onDismiss: () => {} });
  return (
    <section id={props.id}>
      <Show when={layer.isTop()} fallback={<i class="status">inactive</i>}>
        <b class="status">top</b>
      </Show>
      <p id={"sib-" + props.id} ref={e => (g.__sibs[props.id] = e)}>after</p>
    </section>
  );
}
export default function App() {
  const a = createMemo(async () => wait(30, "A"));
  const b = createMemo(async () => wait(300, "B"));
  return (
    <div>
      <Layer id="shell" />
      <Loading fallback={<i>a…</i>}><i>{a()}</i><Layer id="a" /></Loading>
      <Loading fallback={<i>b…</i>}><i>{b()}</i><Layer id="b" /></Loading>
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
      flush();
      expect(stream.container.querySelector("#shell .status")!.textContent).toBe("top");

      let serverA: Element | null = null;
      await stream.deliver(() => (serverA = document.getElementById("sib-a")));
      flush();
      expect(g.__sibs.a).toBe(serverA);
      expect(stream.container.querySelector("#shell .status")!.textContent).toBe("inactive");
      expect(stream.container.querySelector("#a .status")!.textContent).toBe("top");

      let serverB: Element | null = null;
      await stream.deliver(() => (serverB = document.getElementById("sib-b")));
      flush();
      expect(g.__sibs.b).toBe(serverB);
      expect(stream.container.querySelector("#a .status")!.textContent).toBe("inactive");
      expect(stream.container.querySelector("#b .status")!.textContent).toBe("top");
      expect(stream.consoleMessages).toEqual([]);
    } finally {
      delete g.__sibs;
      document.body.querySelectorAll(":scope > div:empty").forEach(el => el.remove());
      stream.cleanup();
    }
  });
});
