/**
 * Checks the hydration value invariant for a primitive against a real, staged stream
 * (`staged-stream-harness.ts`):
 *
 * > A reader claiming server DOM must see the value that produced that DOM. Once its own claim
 * > finishes, it must be able to observe the current client value even if the source never
 * > changes again. Readers that are already interactive must continue to see live state while
 * > other parts of the page hydrate.
 *
 * The page has an interactive shell (a button that renders the value and reads it on click) and
 * two streamed `<Loading>` boundaries, `a` and `b`, that each render the value from their own
 * component. The scenario:
 *
 * 1. hydrate the shell with both boundaries pending, then make the client value live;
 * 2. deliver `a` while `b` is still pending;
 * 3. deliver `b`.
 *
 * It records what each reader saw at each step; tests assert on the report.
 */

import { renderStagedStream } from "./staged-stream-harness.ts";

export type ReaderVariant = {
  /** Module-level code (imports included). */
  module: string;
  /**
   * Statements run at the top of `App` on both sides. Must define `read: () => unknown`, the
   * shell's reader, and `makeLateRead: () => () => unknown`, called in each boundary's component
   * body to get that component's reader.
   */
  setup: string;
  /** Also read the value untracked in each boundary component's body (default true). */
  setupRead?: boolean;
  /** On the client, after the shell hydrated: make the client value live (and differ). */
  makeLive?: () => void | Promise<void>;
};

export type BoundaryReport = {
  /** The node the reader rendered into is the server-rendered one. */
  reusedServerNode: boolean;
  /** `[isHydrating(), value]` for every evaluation of the boundary's rendered expression. */
  reads: [boolean, string][];
  /** `[isHydrating(), value]` read untracked in the component body (setup). */
  setupRead: [boolean, string] | undefined;
  /** Text right after the boundary resumed (later boundaries still pending). */
  textAfterResume: string;
};

export type ReaderReport = {
  serverText: string;
  consoleMessages: string[];
  shell: {
    reusedServerNode: boolean;
    /** Text and click-handler read after `makeLive()`, with both boundaries pending. */
    textWhilePending: string;
    clickWhilePending: string;
  };
  a: BoundaryReport;
  b: BoundaryReport;
  final: { shell: string; a: string; b: string; click: string };
};

const app = (variant: ReaderVariant) => `
const SETUP_READ = ${variant.setupRead !== false};
import { createMemo, isHydrating, Loading, untrack } from "solid-js";
${variant.module}
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
const g = globalThis as any;
g.__reads = { a: [], b: [] };
g.__setupReads = {};
g.__refs = {};
function Late(props: { name: "a" | "b"; ready: string; make: () => () => unknown }) {
  const read = props.make();
  if (SETUP_READ) g.__setupReads[props.name] = [isHydrating(), String(untrack(read))];
  return (
    <b id={props.name} ref={el => (g.__refs[props.name] = el)}>
      {(g.__reads[props.name].push([isHydrating(), String(read())]), String(read()))}
    </b>
  );
}
export default function App() {
  ${variant.setup}
  const a = createMemo(async () => wait(30, "A"));
  const b = createMemo(async () => wait(300, "B"));
  return (
    <div>
      <button id="shell" ref={el => (g.__refs.shell = el)} onClick={() => (g.__click = String(read()))}>
        {String(read())}
      </button>
      <Loading fallback={<i>a…</i>}>
        <i>{a()}</i>
        <Late name="a" ready={a()} make={makeLateRead} />
      </Loading>
      <Loading fallback={<i>b…</i>}>
        <i>{b()}</i>
        <Late name="b" ready={b()} make={makeLateRead} />
      </Loading>
    </div>
  );
}
`;

export async function runReaderScenario(
  variant: ReaderVariant,
  cwd: string,
): Promise<ReaderReport> {
  const { flush } = await import("solid-js");
  const g = globalThis as any;
  const stream = await renderStagedStream(app(variant), cwd);
  if (stream.chunks.length !== 4)
    throw new Error(
      `expected 4 stream chunks (bootstrap, shell, a, b), got ${stream.chunks.length}`,
    );
  const text = (id: string) => document.getElementById(id)?.textContent ?? "<missing>";
  const click = () => {
    (document.getElementById("shell") as HTMLButtonElement).click();
    const value = g.__click as string;
    delete g.__click;
    return value;
  };
  try {
    const parsed = document.createElement("template");
    parsed.innerHTML = stream.chunks[1]!;
    const serverText = parsed.content.querySelector("#shell")?.textContent ?? "<missing>";
    await stream.hydrateShell();
    const shellServer = stream.container.querySelector("#shell");
    await variant.makeLive?.();
    flush();
    await Promise.resolve();
    flush();
    const shell = {
      reusedServerNode: !!shellServer && g.__refs.shell === shellServer,
      textWhilePending: text("shell"),
      clickWhilePending: click(),
    };

    const boundary = async (name: "a" | "b"): Promise<BoundaryReport> => {
      let server: Element | null = null;
      g.__reads[name].length = 0;
      await stream.deliver(() => (server = document.getElementById(name)));
      flush();
      return {
        reusedServerNode:
          !!server && g.__refs[name] === server && document.getElementById(name) === server,
        reads: g.__reads[name].slice(),
        setupRead: g.__setupReads[name],
        textAfterResume: text(name),
      };
    };
    const a = await boundary("a");
    const b = await boundary("b");
    flush();
    await Promise.resolve();
    flush();
    return {
      serverText,
      consoleMessages: stream.consoleMessages.slice(),
      shell,
      a,
      b,
      final: { shell: text("shell"), a: text("a"), b: text("b"), click: click() },
    };
  } finally {
    stream.cleanup();
    delete g.__reads;
    delete g.__refs;
    delete g.__setupReads;
  }
}

/**
 * Asserts the invariant on a report: no hydration warnings; every server node reused; the
 * interactive shell live while boundaries are pending; each boundary's first read (setup and
 * render) during its claim returns the server's value, and its text is live once it resumed,
 * while the later boundary is still pending.
 */
export async function expectInvariant(
  report: ReaderReport,
  values: { server: string; live: string },
): Promise<void> {
  const { expect } = await import("vitest");
  const { server, live } = values;
  expect(report.serverText, "server-rendered text").toBe(server);
  expect(report.consoleMessages, "hydration warnings").toEqual([]);
  expect(report.shell, "interactive shell while boundaries are pending").toEqual({
    reusedServerNode: true,
    textWhilePending: live,
    clickWhilePending: live,
  });
  for (const name of ["a", "b"] as const) {
    const b = report[name];
    expect(b.reusedServerNode, `${name}: server node reused`).toBe(true);
    if (b.setupRead)
      expect(b.setupRead, `${name}: setup read while claiming`).toEqual([true, server]);
    expect(b.reads[0], `${name}: first render read while claiming`).toEqual([true, server]);
    expect(b.textAfterResume, `${name}: text once its claim finished`).toBe(live);
  }
  expect(report.final).toEqual({ shell: live, a: live, b: live, click: live });
}
