import { afterEach, describe, expect, it } from "vitest";
import { affects, createRoot, flush } from "solid-js";
import { createFocusSignal, createRovingScope } from "../src/index.ts";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";

// Elements created at module scope (client only) stand in for ones that exist before the
// boundaries stream in. Each test evaluates the module again, so remove them afterwards.
afterEach(() => {
  document.body.querySelectorAll("[data-staged-probe]").forEach(el => el.remove());
});

const focusModule = `import { createFocusSignal } from "@solid-primitives/focus";
const input =
  typeof document === "undefined"
    ? undefined
    : document.body.appendChild(Object.assign(document.createElement("input"), { id: "focus-probe" }));
input?.setAttribute("data-staged-probe", "");`;

const rovingModule = `import { createRovingScope } from "@solid-primitives/focus";
const makeBox = () => {
  if (typeof document === "undefined") return undefined;
  const box = document.body.appendChild(document.createElement("div"));
  box.setAttribute("data-staged-probe", "");
  box.innerHTML = "<button>x</button><button>y</button>";
  return box;
};
const shellBox = makeBox();`;

// Served to an interactive shell and two streamed boundaries, against a real, staged stream
// (scripts/test-utils/reader-scenario.ts). Tracked reads hold the invariant: the shell is live
// while the boundaries are pending, each boundary's claim reads the server's value and its text
// is live once its own claim finished. A boundary component that also reads the shared value
// untracked in its body (setup) makes Solid discard the claimed server DOM and render that
// boundary again, silently, with the right values (pinned; see #1199).
const check = async (
  report: ReaderReport,
  setupRead: boolean,
  values: { server: string; live: string },
) => {
  if (!setupRead) return expectInvariant(report, values);
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe(values.live);
  expect(report.shell.clickWhilePending).toBe(values.live);
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, values.server]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe(values.live);
  }
  expect(report.final).toEqual({
    shell: values.live,
    a: values.live,
    b: values.live,
    click: values.live,
  });
};

const focusInput = () => {
  document.getElementById("focus-probe")!.focus();
  flush();
};

describe("focus hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false]) {
    it(`createFocusSignal (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: focusModule,
          setup: `const isFocused = createFocusSignal(() => input);
  const read = isFocused;
  const makeLateRead = () => isFocused;`,
          setupRead,
          makeLive: focusInput,
        },
        import.meta.dirname,
      );
      await check(report, setupRead, { server: "false", live: "true" });
    });

    it(`createRovingScope's active (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: rovingModule,
          setup: `const scope = createRovingScope(() => shellBox, { selector: "button" });
  const read = () => scope.active()?.textContent ?? "none";
  const makeLateRead = () => read;`,
          setupRead,
        },
        import.meta.dirname,
      );
      await check(report, setupRead, { server: "none", live: "x" });
    });
  }

  // One primitive per boundary: an untracked setup read of its own value holds the invariant too.
  it("per-boundary createFocusSignal and createRovingScope hold it with a setup read", async () => {
    const focus = await runReaderScenario(
      {
        module: focusModule,
        setup: `const read = createFocusSignal(() => input);
  const makeLateRead = () => createFocusSignal(() => input);`,
        makeLive: focusInput,
      },
      import.meta.dirname,
    );
    await expectInvariant(focus, { server: "false", live: "true" });
    document.body.querySelectorAll("[data-staged-probe]").forEach(el => el.remove());

    const roving = await runReaderScenario(
      {
        module: rovingModule,
        setup: `const scope = createRovingScope(() => shellBox, { selector: "button" });
  const read = () => scope.active()?.textContent ?? "none";
  const makeLateRead = () => {
    const own = createRovingScope(() => makeBox(), { selector: "button" });
    return () => own.active()?.textContent ?? "none";
  };`,
      },
      import.meta.dirname,
    );
    await expectInvariant(roving, { server: "none", live: "x" });
  });

  // Targets that are refs inside a streamed boundary: the live value doesn't depend on the read
  // (the effects follow the ref, not the reader), so once that boundary's claim finishes its
  // readers show the live state, while the later boundary is still pending.
  it("boundary-local targets go live once their own claim finishes", async () => {
    const stream = await renderStagedStream(
      `
import { createMemo, createSignal, Loading } from "solid-js";
import { createFocusSignal, createRovingScope } from "@solid-primitives/focus";
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
function Late(props: { name: string; ready: string }) {
  const [input, setInput] = createSignal<HTMLElement>();
  const focused = createFocusSignal(input);
  const [box, setBox] = createSignal<HTMLElement>();
  const scope = createRovingScope(box, { selector: "button" });
  return (
    <>
      <input id={"in-" + props.name} ref={setInput} />
      <b id={"f-" + props.name}>{String(focused())}</b>
      <div ref={setBox}><button id={"btn-" + props.name}>x</button></div>
      <b id={"r-" + props.name}>{scope.active()?.id ?? "none"}</b>
    </>
  );
}
export default function App() {
  const a = createMemo(async () => wait(30, "A"));
  const b = createMemo(async () => wait(300, "B"));
  return (
    <div>
      <Loading fallback={<i>a…</i>}><i>{a()}</i><Late name="a" ready={a()} /></Loading>
      <Loading fallback={<i>b…</i>}><i>{b()}</i><Late name="b" ready={b()} /></Loading>
    </div>
  );
}`,
      import.meta.dirname,
    );
    const text = (id: string) => document.getElementById(id)?.textContent;
    try {
      expect(stream.chunks.length).toBe(4);
      await stream.hydrateShell();
      let serverInput: HTMLElement | null = null;
      // Focused before the boundary resumes: its claim renders the server's `false`.
      await stream.deliver(() => {
        serverInput = document.getElementById("in-a");
        serverInput!.focus();
      });
      flush();
      expect(document.getElementById("in-a")).toBe(serverInput);
      expect(text("f-a")).toBe("true");
      expect(text("r-a")).toBe("btn-a");
      expect(document.getElementById("btn-a")!.getAttribute("tabindex")).toBe("0");

      await stream.deliver();
      flush();
      expect(text("f-a")).toBe("true");
      expect(text("f-b")).toBe("false");
      expect(text("r-b")).toBe("btn-b");
      expect(stream.consoleMessages).toEqual([]);
    } finally {
      stream.cleanup();
    }
  });

  // Structural branching: <Show when={isFocused()}> hydrates cleanly across shell and streamed
  // boundaries, preserving sibling server DOM and toggling on focus/blur.
  it("<Show when={isFocused()}> hydrates cleanly across shell and streamed boundaries", async () => {
    const stream = await renderStagedStream(
      `import { createMemo, Loading, Show } from "solid-js";
${focusModule}
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
g.__sibs = {};
function Indicator(props: { id: string; focused: () => boolean }) {
  return (
    <section id={props.id}>
      <Show when={props.focused()} fallback={<i class="status">blurred</i>}>
        <b class="status">focused</b>
      </Show>
      <p id={"sib-" + props.id} ref={el => (g.__sibs[props.id] = el)}>after</p>
    </section>
  );
}
export default function App() {
  const focused = createFocusSignal(() => input);
  const a = createMemo(async () => wait(30, "A"));
  const b = createMemo(async () => wait(300, "B"));
  return (
    <div>
      <Indicator id="shell" focused={focused} />
      <Loading fallback={<i>a…</i>}><i>{a()}</i><Indicator id="a" focused={focused} /></Loading>
      <Loading fallback={<i>b…</i>}><i>{b()}</i><Indicator id="b" focused={focused} /></Loading>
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
      expect(stream.container.querySelector("#shell .status")!.textContent).toBe("blurred");
      focusInput();
      expect(stream.container.querySelector("#shell .status")!.textContent).toBe("focused");

      for (const name of ["a", "b"] as const) {
        let serverSib: Element | null = null;
        await stream.deliver(() => (serverSib = document.getElementById(`sib-${name}`)));
        flush();
        expect(g.__sibs[name]).toBe(serverSib);
        expect(stream.container.querySelector(`#${name} .status`)!.textContent).toBe("focused");
      }

      document.getElementById("focus-probe")!.blur();
      flush();
      expect(stream.container.querySelector("#shell .status")!.textContent).toBe("blurred");
      expect(stream.container.querySelector("#a .status")!.textContent).toBe("blurred");
      expect(stream.container.querySelector("#b .status")!.textContent).toBe("blurred");
      expect(stream.consoleMessages).toEqual([]);
    } finally {
      delete g.__sibs;
      stream.cleanup();
    }
  });

  it("createFocusSignal and createRovingScope().active are real Solid sources accepted by affects()", () => {
    createRoot(dispose => {
      const focused = createFocusSignal(() => undefined);
      const scope = createRovingScope(() => undefined);
      expect(() => affects(focused)).not.toThrow();
      expect(() => affects(scope.active)).not.toThrow();
      dispose();
    });
  });
});
