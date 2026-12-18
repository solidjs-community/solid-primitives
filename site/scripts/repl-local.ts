import { build, type OutputFile } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/**
 * Dev-only: serves a browser bundle of a workspace package that isn't on npm yet, so its README
 * REPLs run on the local site before the first release.
 *
 * `generate.ts` points the REPL import map of a never-released package (version `0.0.0`) at
 * `/__repl-local/<name>/<subpath>.js` instead of esm.sh, which can't serve it. Each entry request
 * bundles every export of the package from source in one esbuild pass with code splitting, so
 * subpaths (`./testing`, an adapter) share one copy of the package's modules and its context
 * objects. Solid stays external: the REPL's import map provides the one runtime the preview uses.
 * In a production build nothing serves this path, which fails the same way esm.sh would for an
 * unreleased package.
 */
const PREFIX = "/__repl-local/";
const PKG_NAME_RE = /^[a-z0-9-]+$/i;
const EXTERNAL = ["solid-js", "solid-js/*", "@solidjs/web", "@solidjs/web/*", "@solidjs/signals"];

const packagesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "packages",
);

type ExportTarget = string | { [condition: string]: ExportTarget };

/** The source path of one export: the `@solid-primitives/source` condition, at any depth. */
function sourceOf(target: ExportTarget): string | undefined {
  if (typeof target === "string") return target;
  if (typeof target["@solid-primitives/source"] === "string")
    return target["@solid-primitives/source"];
  for (const nested of Object.values(target)) {
    const found = typeof nested === "object" ? sourceOf(nested) : undefined;
    if (found) return found;
  }
  return undefined;
}

/** `{ "index": "src/index.ts", "testing": "src/testing/index.ts", ... }` from the export map. */
function entryPoints(pkgDir: string): Record<string, string> {
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
  const entries: Record<string, string> = {};
  for (const [subpath, target] of Object.entries<ExportTarget>(pkg.exports ?? {})) {
    const source = sourceOf(target);
    if (!source || subpath.includes("*")) continue;
    const name = subpath === "." ? "index" : subpath.replace(/^\.\//, "");
    entries[name] = path.join(pkgDir, source);
  }
  return entries;
}

export function replLocalPackages(): Plugin {
  const outputs = new Map<string, Map<string, OutputFile>>();
  const inflight = new Map<string, Promise<Map<string, OutputFile>>>();

  function bundle(name: string): Promise<Map<string, OutputFile>> {
    const existing = inflight.get(name);
    if (existing) return existing;
    const pkgDir = path.resolve(packagesDir, name);
    const p = (async () => {
      const result = await build({
        entryPoints: entryPoints(pkgDir),
        absWorkingDir: pkgDir,
        bundle: true,
        splitting: true,
        format: "esm",
        platform: "browser",
        target: "es2022",
        conditions: ["@solid-primitives/source", "browser"],
        external: EXTERNAL,
        outdir: "/out",
        chunkNames: "chunks/[name]-[hash]",
        write: false,
        logLevel: "silent",
      });
      const nextFiles = new Map<string, OutputFile>();
      // Retain previously served content-addressed chunks across rebuilds so in-flight entry loads succeed.
      const prev = outputs.get(name);
      if (prev) {
        let kept = 0;
        for (const [k, v] of prev) {
          if (k.startsWith("chunks/") && kept < 64) {
            nextFiles.set(k, v);
            kept++;
          }
        }
      }
      for (const f of result.outputFiles) {
        nextFiles.set(path.relative("/out", f.path).replaceAll("\\", "/"), f);
      }
      outputs.set(name, nextFiles);
      return nextFiles;
    })().finally(() => {
      if (inflight.get(name) === p) inflight.delete(name);
    });
    inflight.set(name, p);
    return p;
  }

  return {
    name: "repl-local-packages",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split("?")[0];
        if (!url?.startsWith(PREFIX)) return next();
        const [name, ...rest] = url.slice(PREFIX.length).split("/");
        const file = rest.join("/");
        if (!name || !file || !PKG_NAME_RE.test(name)) return next();
        const pkgDir = path.resolve(packagesDir, name);
        if (!pkgDir.startsWith(`${packagesDir}${path.sep}`)) return next();
        const manifestPath = path.join(pkgDir, "package.json");
        if (!fs.existsSync(manifestPath)) return next();
        // Only serve unreleased workspace packages (matching generate.ts's 0.0.0 check).
        try {
          const pkg = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
          if (pkg.version !== "0.0.0") return next();
        } catch {
          return next();
        }
        try {
          // Rebuild on every entry request so edits show up on reload; chunks come from that build.
          const files =
            file.startsWith("chunks/") && outputs.has(name)
              ? outputs.get(name)!
              : await bundle(name);
          const output = files.get(file);
          if (!output) {
            res.statusCode = 404;
            return res.end(`[repl-local] ${name} has no ${file}`);
          }
          // The REPL preview is a sandboxed srcdoc iframe (null origin): module scripts need CORS.
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.setHeader("Content-Type", "text/javascript; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(output.text);
        } catch (error) {
          res.statusCode = 500;
          res.end(`[repl-local] ${name}: ${error instanceof Error ? error.message : error}`);
        }
      });
    },
  };
}
