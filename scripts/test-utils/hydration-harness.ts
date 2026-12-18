/**
 * Real server-render → client-hydrate round trip, for catching hydration hazards that
 * per-package `test/server.test.ts` files structurally cannot: those run under this
 * monorepo's `@solid-primitives/source` resolve condition, so every `@solid-primitives/*`
 * import resolves to workspace `src` instead of the published `dist` build a real consumer
 * gets from node_modules.
 *
 * The SERVER half genuinely closes that gap: it's rendered in a real `node` subprocess with no
 * special resolve conditions, so `@solid-primitives/*` and `@solidjs/web` resolve exactly as
 * they would for a real npm consumer (dist builds, the real "node" export condition).
 *
 * The CLIENT half does not close it the same way. `hydrate()` runs back in the calling Vitest
 * worker, so the dom-compiled fixture's own `@solid-primitives/*` imports still resolve through
 * Vite's module graph — this project's `@solid-primitives/source` condition is active there,
 * i.e. workspace `src`, not `dist` (confirmed empirically: a marker export added only to a
 * package's `src` was visible from inside the dynamically-imported dom module). For packages
 * with no JSX of their own — the common case for `create*` primitives — this doesn't affect the
 * property under test: Solid's owner-id allocation lives entirely in `@solidjs/signals`'s
 * runtime and doesn't depend on whether the *calling* code was pre-compiled. It would matter for
 * a package whose own public surface includes JSX.
 *
 * ⚠️ Because the server half resolves `dist` and the client half resolves `src`, a **stale**
 * `dist` build (edited `src` without rebuilding) makes the two halves run genuinely different
 * code — e.g. one side still has an old `createMemo` the other doesn't — which desyncs owner-id
 * allocation for real and surfaces as a false-positive "unclaimed server-rendered node" warning
 * that has nothing to do with the hazard under test. Rebuild (`pnpm -w build`, or scoped to the
 * touched packages) after editing a package's `src` and before trusting a hydration test result.
 *
 * See the hope-ui solid-primitives-eval.md "transform-boundary hydration hazard": a
 * render-body `createSignal(fn)`/`createMemo(fn)` living in an un-transformed dependency was
 * reported to desync hydration ids between server and client. Whether that's a general
 * solid-js limitation or specific to a non-standard SSR harness, this test proves (or
 * disproves) it for each package using the real, standard `@solidjs/web` renderToString +
 * hydrate pipeline — no custom harness of our own to second-guess.
 */

import { transformAsync } from "@solidjs/compiler";
import { transformWithOxc } from "vite";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

async function compile(source: string, generate: "ssr" | "dom"): Promise<string> {
  // Same pipeline as the package build (unplugin-solid): the Solid compiler leaves TypeScript
  // syntax in place, so types are stripped from its output afterwards.
  const { code } = await transformAsync(source, {
    filename: "hydration-app.tsx",
    moduleName: "@solidjs/web",
    generate,
    hydratable: true,
  });
  if (!code) throw new Error("[hydration-harness] @solidjs/compiler produced no output");
  const stripped = await transformWithOxc(code, "hydration-app.tsx", {
    lang: "tsx",
    sourcemap: false,
    target: "esnext",
  });
  return stripped.code;
}

type PreparedFixture = { output: string; App: (props: object) => unknown };

export type HydrationRoundTripOptions = {
  /**
   * Render with `renderToStream` instead of `renderToString`, wait for the whole stream, and run
   * its hydration scripts (bootstrap included) before `hydrate()`. Needed for async values: only
   * the streamed payload carries them to the client.
   */
  stream?: boolean;
};

// Compiling + spawning the SSR subprocess is deterministic given (appSource, cwd), so it's
// cached and reused across every `it()` block in a test file that shares the same fixture
// source — each test still gets its own fresh container/hydrate() call, only the expensive
// "produce the server HTML" step is shared.
const fixtureCache = new Map<string, Promise<PreparedFixture>>();

async function prepareFixture(
  appSource: string,
  cwd: string,
  stream: boolean,
): Promise<PreparedFixture> {
  const key = `${cwd}\0${stream}\0${appSource}`;
  let entry = fixtureCache.get(key);
  if (!entry) {
    entry = (async () => {
      const [ssrCode, domCode] = await Promise.all([
        compile(appSource, "ssr"),
        compile(appSource, "dom"),
      ]);

      const serverEntry = stream
        ? `${ssrCode}\nimport { generateHydrationScript, renderToStream } from "@solidjs/web";\nlet out = generateHydrationScript();\nconst decoder = new TextDecoder();\nfor await (const chunk of renderToStream(() => App({})).readable) out += decoder.decode(chunk, { stream: true });\nprocess.stdout.write(out + decoder.decode());\n`
        : `${ssrCode}\nimport { renderToString } from "@solidjs/web";\nprocess.stdout.write(renderToString(() => App({})));\n`;

      const output = execFileSync(process.execPath, ["--input-type=module"], {
        cwd,
        input: serverEntry,
        encoding: "utf8",
        stdio: ["pipe", "pipe", "inherit"],
      });

      // The dom module is written next to the package so its bare imports resolve like the
      // package's own, imported once (the cache keeps the component, not the path), and deleted
      // right away. An exit hook is not enough: Vitest ends workers without emitting "exit".
      const tmpDir = mkdtempSync(join(cwd, ".hydration-harness-"));
      let App: PreparedFixture["App"];
      try {
        const domFile = join(tmpDir, "app.dom.mjs");
        writeFileSync(domFile, domCode);
        App = (await import(pathToFileURL(domFile).href)).default;
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }

      return { output, App };
    })();
    fixtureCache.set(key, entry);
  }
  return entry;
}

export type HydrationRoundTripResult = {
  /** Server markup before hydration, with hydration scripts removed. */
  html: string;
  /** `container` element the server HTML was hydrated into — still attached to `document.body`. */
  container: HTMLElement;
  /** Server-rendered top-level nodes, captured before hydration. */
  serverNodes: Node[];
  /** Every `console.error`/`console.warn` message emitted while `hydrate()` ran. */
  consoleMessages: string[];
  /** Removes `container` from the document. Call in test cleanup. */
  cleanup: () => void;
};

// The console.error/console.warn monkey-patch and the shared `globalThis._$HY` reset below are
// not reentrant — serialize calls (across concurrent `it()`s/files sharing this module) through
// one chain so a second call can't restore/reassign globals out from under a first call still
// mid-hydrate.
let runQueue: Promise<unknown> = Promise.resolve();

async function runHydrationRoundTrip(
  appSource: string,
  cwd: string,
  options: HydrationRoundTripOptions,
): Promise<HydrationRoundTripResult> {
  const { output, App } = await prepareFixture(appSource, cwd, !!options.stream);

  const container = document.createElement("div");
  container.innerHTML = output;
  // Parse once. jsdom leaves scripts inert, so collect them in document order before hydration.
  const scripts = Array.from(container.querySelectorAll("script"), script => {
    script.remove();
    return script.textContent;
  });
  const html = scripts.length ? container.innerHTML : output;
  const serverNodes = Array.from(container.childNodes);
  document.body.appendChild(container);

  const messages: string[] = [];
  let dispose: (() => void) | undefined;
  const originalError = console.error;
  const originalWarn = console.warn;
  console.error = (...args: unknown[]) => {
    messages.push(args.map(String).join(" "));
  };
  console.warn = (...args: unknown[]) => {
    messages.push(args.map(String).join(" "));
  };

  try {
    const { hydrate } = await import("@solidjs/web");
    if (options.stream) {
      delete (globalThis as any)._$HY;
      // Indirect eval: run each script in global scope, as a browser would.
      for (const script of scripts) (0, eval)(script);
    } else {
      // Equivalent of executing the inline <script> generateHydrationScript() embeds in real SSR
      // HTML — jsdom doesn't run scripts assigned via .innerHTML, so this sets up the same global
      // hydrate() otherwise expects to already be there.
      (globalThis as any)._$HY = { events: [], completed: new WeakSet(), r: {}, fe() {} };
    }
    dispose = hydrate(() => App({}), container);
    // Solid finalizes hydration (drainHydrationCallbacks) via a `setTimeout`, after any
    // microtask-scheduled reactive updates have settled — wait for both ticks so a
    // late-firing hydration-mismatch warning isn't missed by the console restore below.
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
  } finally {
    console.error = originalError;
    console.warn = originalWarn;
  }

  return {
    html,
    container,
    serverNodes,
    consoleMessages: messages,
    cleanup: () => {
      dispose?.();
      container.remove();
    },
  };
}

/**
 * `appSource` must be a self-contained `.tsx` module (no relative imports — only bare
 * package specifiers) whose default export is a zero-prop Solid component.
 *
 * `cwd` should be the consuming package's directory (e.g. `import.meta.dirname` from a
 * `test/*.test.tsx` file two levels under the package root) so that `node`'s bare-specifier
 * resolution walks up to the workspace's real `node_modules`, exactly as it would for an
 * installed consumer.
 */
export function renderHydrationRoundTrip(
  appSource: string,
  cwd: string,
  options: HydrationRoundTripOptions = {},
): Promise<HydrationRoundTripResult> {
  const run = runQueue.then(() => runHydrationRoundTrip(appSource, cwd, options));
  // Keep the queue alive even if this run rejects, so a failing test doesn't wedge the ones after it.
  runQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export type PrimitiveHydrationFixture = {
  /** Import lines for the fixture module, e.g. `import { createX } from "@solid-primitives/x";`. */
  imports: string;
  /** Statements run in the component body before anything is rendered: the primitive call(s). */
  setup: string;
  /** Optional JSX rendered before the sibling probe, e.g. `<b id="v">{String(value())}</b>`. */
  body?: string;
  /** Inspect the hydrated container (e.g. that a value read in `body` updated) before cleanup. */
  inspect?: (container: HTMLElement) => void;
  options?: HydrationRoundTripOptions;
};

/**
 * Asserts that a primitive hydrates without shifting anyone else's hydration ids: renders
 * `setup` in a component body followed by a sibling element, round-trips it through
 * {@link renderHydrationRoundTrip}, and checks that hydration logged nothing (no "Hydration key
 * miss", no "unclaimed server-rendered node") and that the sibling's `ref` ran on the
 * server-rendered element.
 *
 * Comparing `createUniqueId()` text is not enough: when a client-only owner shifts the ids, the
 * id text often still matches while every later element misses its key.
 *
 * @param cwd the consuming package's test directory (`import.meta.dirname`)
 */
export async function expectPrimitiveHydrates(
  fixture: PrimitiveHydrationFixture,
  cwd: string,
): Promise<void> {
  const [{ expect }, { flush }] = await Promise.all([import("vitest"), import("solid-js")]);
  const source = `
${fixture.imports}
export default function App() {
  ${fixture.setup}
  return (
    <div>
      ${fixture.body ?? ""}
      <p id="hydration-sibling" ref={el => { el.dataset.hydrated = "yes"; }}>after</p>
    </div>
  );
}
`;
  const result = await renderHydrationRoundTrip(source, cwd, fixture.options);
  try {
    flush();
    expect(result.consoleMessages).toEqual([]);
    const sibling = result.container.querySelector<HTMLElement>("#hydration-sibling");
    expect(sibling, "the sibling should be the server-rendered element").not.toBeNull();
    expect(sibling!.dataset.hydrated).toBe("yes");
    fixture.inspect?.(result.container);
  } finally {
    result.cleanup();
  }
}
