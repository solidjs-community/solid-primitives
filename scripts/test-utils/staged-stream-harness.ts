/**
 * Streamed SSR → staged client hydration, for testing what readers see while part of the page is
 * still streaming. `hydration-harness.ts`'s stream mode collects the whole stream before
 * `hydrate()`; this one hydrates the shell first, then delivers each streamed `<Loading>`
 * boundary on demand, the way a browser receives them:
 *
 * 1. The server half renders `renderToStream` in a real `node` subprocess (published `dist`
 *    builds, as in `hydration-harness.ts`) and returns its chunks separately. Boundaries must
 *    resolve in separate chunks (give their server data different delays).
 * 2. `hydrateShell()` mounts the first two chunks (the bootstrap script and the shell), runs
 *    their scripts and calls `hydrate()`.
 * 3. `deliver()` appends the next chunk to the document and runs its scripts: Solid's `$df`
 *    swaps the server-rendered boundary content into place, and the client resumes it.
 *
 * Console errors and warnings are collected from `hydrateShell()` until `cleanup()`. Rebuild
 * (`pnpm -w build`) after editing a package's `src`: the server half resolves `dist`.
 */

import { transformAsync } from "@solidjs/compiler";
import { transformWithOxc } from "vite";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

async function compile(source: string, generate: "ssr" | "dom"): Promise<string> {
  const { code } = await transformAsync(source, {
    filename: "staged-stream-app.tsx",
    moduleName: "@solidjs/web",
    generate,
    hydratable: true,
  });
  if (!code) throw new Error("[staged-stream-harness] @solidjs/compiler produced no output");
  return (
    await transformWithOxc(code, "staged-stream-app.tsx", {
      lang: "tsx",
      sourcemap: false,
      target: "esnext",
    })
  ).code;
}

export type StagedStream = {
  /** The server's chunks: [bootstrap script, shell, ...one per resolved boundary]. */
  chunks: string[];
  /** Hydration root (attached to `document.body`). */
  container: HTMLElement;
  /** Every console error/warning since `hydrateShell()`. */
  consoleMessages: string[];
  /** Mounts the shell's server HTML, runs its scripts and hydrates it. */
  hydrateShell: () => Promise<void>;
  /** Number of boundary chunks not yet delivered. */
  pending: () => number;
  /**
   * Delivers the next boundary chunk. `beforeResume` runs right after its scripts swap the
   * server HTML into place and before the client resumes the boundary (a microtask later), so it
   * can capture the server-rendered nodes.
   */
  deliver: (beforeResume?: () => void) => Promise<void>;
  cleanup: () => void;
};

const settle = async () => {
  for (let i = 0; i < 3; i++) await Promise.resolve();
  await new Promise(resolve => setTimeout(resolve, 0));
};

/**
 * `appSource` is a self-contained `.tsx` module whose default export is a zero-prop component;
 * `cwd` the consuming package's directory (`import.meta.dirname` of its test), so bare imports
 * resolve as for an installed consumer.
 */
export async function renderStagedStream(appSource: string, cwd: string): Promise<StagedStream> {
  const [ssrCode, domCode] = await Promise.all([
    compile(appSource, "ssr"),
    compile(appSource, "dom"),
  ]);
  const serverEntry = `${ssrCode}
import { generateHydrationScript, renderToStream } from "@solidjs/web";
const chunks = [generateHydrationScript()];
const decoder = new TextDecoder();
for await (const chunk of renderToStream(() => App({})).readable) chunks.push(decoder.decode(chunk));
process.stdout.write(JSON.stringify(chunks));
`;
  const chunks = JSON.parse(
    execFileSync(process.execPath, ["--input-type=module"], {
      cwd,
      input: serverEntry,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "inherit"],
    }),
  ) as string[];

  const tmpDir = mkdtempSync(join(cwd, ".staged-stream-"));
  let App: (props: object) => unknown;
  try {
    const domFile = join(tmpDir, "app.dom.mjs");
    writeFileSync(domFile, domCode);
    App = (await import(pathToFileURL(domFile).href)).default;
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  const container = document.createElement("div");
  const consoleMessages: string[] = [];
  const originalError = console.error;
  const originalWarn = console.warn;
  const appended: Node[] = [];
  let next = 2;
  let dispose: (() => void) | undefined;

  // Parses `html`, moves its non-script nodes into `parent` and runs its scripts in order, in
  // global scope, as a browser would (jsdom leaves parsed scripts inert).
  const mount = (html: string, parent: Element) => {
    const template = document.createElement("template");
    template.innerHTML = html;
    const scripts: string[] = [];
    for (const script of Array.from(template.content.querySelectorAll("script"))) {
      scripts.push(script.textContent ?? "");
      script.remove();
    }
    for (const node of Array.from(template.content.childNodes)) {
      if (parent !== container) appended.push(node);
      parent.appendChild(node);
    }
    for (const script of scripts) (0, eval)(script);
  };

  return {
    chunks,
    container,
    consoleMessages,
    pending: () => chunks.length - next,
    async hydrateShell() {
      document.body.appendChild(container);
      console.error = (...args: unknown[]) => void consoleMessages.push(args.map(String).join(" "));
      console.warn = (...args: unknown[]) => void consoleMessages.push(args.map(String).join(" "));
      delete (globalThis as any)._$HY;
      mount(chunks[0]! + chunks[1]!, container);
      const { hydrate } = await import("@solidjs/web");
      dispose = hydrate(() => App({}), container);
      await settle();
    },
    async deliver(beforeResume) {
      const chunk = chunks[next++];
      if (chunk === undefined) throw new Error("[staged-stream-harness] no chunk left");
      mount(chunk, document.body);
      beforeResume?.();
      await settle();
    },
    cleanup() {
      try {
        dispose?.();
      } finally {
        console.error = originalError;
        console.warn = originalWarn;
        container.remove();
        for (const node of appended) (node as ChildNode).remove?.();
        delete (globalThis as any)._$HY;
      }
    },
  };
}
