// Guards against unresolved pnpm workspace-protocol strings (`catalog:`,
// `catalog:<name>`, `workspace:`) making it into a package's PUBLISHED
// manifest. Source package.json files are expected to contain these
// protocols — pnpm resolves them at pack/publish time. This script actually
// packs every package (via `pnpm pack`, the same manifest-resolution path
// `pnpm publish` uses) and inspects the packed package/package.json, not the
// source file, so it only fails on a genuine resolution failure.
//
// Background: @solid-primitives/event-listener@3.0.0-next.4 and
// @solid-primitives/pagination@1.0.0-next.7 were published to npm with
// literal "catalog:peer" strings left in peerDependencies, which breaks
// plain npm/yarn installs (EUNSUPPORTEDPROTOCOL). See
// https://github.com/solidjs-community/solid-primitives/issues/1052.
//
// It also scans the BUILT output inside each packed tarball (what consumers actually
// install) for two kinds of breakage that no workspace test can see, because tests resolve
// `@solid-primitives/*` to `src` and alias old Solid paths:
//   1. imports of Solid 1.x subpaths that no longer exist in Solid 2.0 (`solid-js/web`,
//      `solid-js/store`, ...), which fail at import time with ERR_PACKAGE_PATH_NOT_EXPORTED.
//      Typically caused by compiling JSX without `moduleName: "@solidjs/web"`.
//   2. imports of any package the manifest does not declare as a dependency, peer dependency or
//      optional dependency (e.g. dist importing `@solid-primitives/utils` while it is not a
//      dependency). Consumers cannot resolve it under strict installs (pnpm, Yarn PnP).
//   3. dependency code bundled into dist (a `node_modules/` folder in the tarball). tsdown inlines
//      any import that isn't declared in `dependencies`/`peerDependencies`, so a devDependency-only
//      `@solidjs/web` got bundled with the browser build's `isServer = false` baked in, and the
//      primitives ran client code on the server. Declare the package as a peer instead.
// It also guards the published `exports` map:
//   4. every file an export condition points at must exist in the tarball (a `solid` condition
//      pointing at a never-built `dist/index.jsx` broke every bundler that resolves it).
//   5. a package whose DOM build calls `template(...)` (JSX creating DOM elements) must route the
//      server conditions (`node`, `worker`, `deno`) to its `dist/server` build: the DOM build calls
//      `template(...)` at module scope, which throws "Client-only API called on the server side"
//      the moment the package is imported during SSR. The server build is produced by the second
//      config in tsdown.config.ts for every package whose exports reference `./dist/server/`.
// Comments are ignored, so JSDoc examples (`import x from "some-lib"`) are not reported.
// Packages that still target Solid 1.x (peer `solid-js` ^1) are exempt from check 1.
// See https://github.com/solidjs-community/solid-primitives/issues/1098.
//
// Usage: pnpm run verify:manifests
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { builtinModules } from "node:module";
import { isUnmigratedPackage } from "./utils/unmigrated-packages.js";
import { resolveRootExport } from "./utils/resolve-export.js";

const repoRoot = path.resolve(import.meta.dirname, "..");
const DEP_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;
const BAD_PROTOCOLS = ["catalog:", "workspace:"];
// Solid 1.x subpaths that were removed or moved in Solid 2.0.
const REMOVED_SOLID_SUBPATHS =
  /^solid-js\/(web|store|html|h|universal|jsx-runtime|jsx-dev-runtime)(\/|$)/;
const SERVER_CONDITIONS = ["node", "worker", "deno"] as const;
// a named import of `template` from the DOM runtime, i.e. output of a `generate: "dom"` JSX build
const DOM_TEMPLATE_IMPORT = /\bimport\s*\{[^}]*\btemplate\b[^}]*\}\s*from\s*["']@solidjs\/web["']/;
const IMPORT_SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;

/** Removes block comments and whole-line `//` comments so JSDoc examples are not scanned as imports. */
const stripComments = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

/** Collects every `condition -> target` pair in an `exports` map (nested conditions flattened). */
const exportTargets = (exports: unknown, condition = "default"): [string, string][] => {
  if (typeof exports === "string") return [[condition, exports]];
  if (Array.isArray(exports)) return exports.flatMap(item => exportTargets(item, condition));
  if (exports && typeof exports === "object")
    return Object.entries(exports).flatMap(([key, value]) =>
      exportTargets(value, key.startsWith(".") ? condition : key),
    );
  return [];
};

/** Package name of a bare import specifier (`@scope/pkg/sub` -> `@scope/pkg`), or null if not a package import. */
const packageNameOf = (specifier: string): string | null => {
  if (specifier.startsWith(".") || specifier.startsWith("/")) return null;
  if (specifier.startsWith("node:") || specifier.startsWith("data:")) return null;
  if (builtinModules.includes(specifier)) return null;
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
};

const targetsSolid1 = (manifest: any): boolean => {
  const range = manifest.peerDependencies?.["solid-js"];
  return typeof range === "string" && /^[\^~>=<\s]*1\./.test(range);
};

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.(m?js|d\.m?ts)$/.test(entry.name)) yield full;
  }
}

/** Relative paths of every `node_modules` directory below `root` (not descending into them). */
function findNodeModules(root: string, dir = root): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    if (entry.name === "node_modules") found.push(path.relative(root, full));
    else found.push(...findNodeModules(root, full));
  }
  return found;
}

type PackedPackage = { name: string; version: string; filename: string };

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "verify-manifests-"));

let packed: PackedPackage[];
try {
  const output = execFileSync(
    "pnpm",
    ["pack", "--recursive", "--json", "--pack-destination", tmpDir],
    { cwd: repoRoot, encoding: "utf8", maxBuffer: 1024 * 1024 * 64 },
  );
  packed = JSON.parse(output);
} catch (err) {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  throw err;
}

const failures: string[] = [];
const distFailures: string[] = [];
const undeclaredFailures: string[] = [];
const exportsFailures: string[] = [];
const bundledFailures: string[] = [];

// Solid 1.x packages are not checked until they are migrated (see scripts/utils/unmigrated-packages.ts)
const checked = packed.filter(pkg => !isUnmigratedPackage(pkg.name));

for (const pkg of checked) {
  const manifestText = execFileSync("tar", ["-xzO", "-f", pkg.filename, "package/package.json"], {
    encoding: "utf8",
  });
  const manifest = JSON.parse(manifestText);

  for (const field of DEP_FIELDS) {
    const deps = manifest[field];
    if (!deps) continue;
    for (const [dep, range] of Object.entries(deps)) {
      if (typeof range === "string" && BAD_PROTOCOLS.some(p => range.startsWith(p))) {
        failures.push(`${pkg.name}@${pkg.version} ${field}.${dep} = "${range}"`);
      }
    }
  }

  // Scan the built output that consumers actually install.
  const extractDir = fs.mkdtempSync(path.join(tmpDir, "extract-"));
  execFileSync("tar", ["-xzf", pkg.filename, "-C", extractDir]);
  const packageDir = path.join(extractDir, "package");
  const targets = exportTargets(manifest.exports);
  for (const [condition, target] of targets) {
    // `@solid-primitives/source` is a workspace-only condition; `src` is intentionally unpublished
    if (condition === "@solid-primitives/source" || target.includes("*")) continue;
    if (!fs.existsSync(path.join(packageDir, target))) {
      exportsFailures.push(
        `${pkg.name}@${pkg.version} exports condition "${condition}" points at "${target}", which is not in the package`,
      );
    }
  }

  const distDir = path.join(packageDir, "dist");
  if (!fs.existsSync(distDir)) continue;

  for (const bundled of findNodeModules(path.join(extractDir, "package"))) {
    bundledFailures.push(`${pkg.name}@${pkg.version} ships ${bundled}`);
  }

  const declared = new Set([
    manifest.name,
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ]);
  const solid1 = targetsSolid1(manifest);
  const reported = new Set<string>();

  let domTemplateFile: string | undefined;

  for (const file of walk(distDir)) {
    const rel = path.relative(packageDir, file);
    const text = stripComments(fs.readFileSync(file, "utf8"));
    if (!solid1 && !domTemplateFile && !rel.startsWith(`dist${path.sep}server${path.sep}`)) {
      if (DOM_TEMPLATE_IMPORT.test(text)) domTemplateFile = rel;
    }
    for (const [, specifier] of text.matchAll(IMPORT_SPECIFIER)) {
      if (!specifier) continue;
      const key = `${rel}\0${specifier}`;
      if (reported.has(key)) continue;

      if (!solid1 && REMOVED_SOLID_SUBPATHS.test(specifier)) {
        reported.add(key);
        distFailures.push(
          `${pkg.name}@${pkg.version} ${rel} imports "${specifier}", which does not exist in Solid 2.0 (use "@solidjs/web" / "solid-js")`,
        );
        continue;
      }
      const dependency = packageNameOf(specifier);
      if (dependency && !declared.has(dependency)) {
        reported.add(key);
        undeclaredFailures.push(
          `${pkg.name}@${pkg.version} ${rel} imports "${specifier}", but "${dependency}" is not a dependency or peerDependency`,
        );
      }
    }
  }

  if (domTemplateFile) {
    // Resolve in key order, as the runtime does: a server key listed after `default` never wins.
    const missing = SERVER_CONDITIONS.filter(
      condition =>
        !resolveRootExport(manifest.exports, new Set([condition, "import"]))?.startsWith(
          "./dist/server/",
        ),
    );
    if (missing.length > 0) {
      exportsFailures.push(
        `${pkg.name}@${pkg.version} ${domTemplateFile} is a DOM JSX build, but under the ${missing.map(c => `"${c}"`).join(", ")} condition(s) its exports do not resolve to a "./dist/server/" build`,
      );
    }
  }
}

let failed = false;

if (failures.length > 0) {
  failed = true;
  console.error("Unresolved workspace-protocol strings found in packed manifests:\n");
  for (const f of failures) console.error(`  - ${f}`);
  console.error(
    "\nThese packages would be published to npm broken (npm/yarn can't resolve `catalog:`/`workspace:`). Aborting release.\n",
  );
}

if (distFailures.length > 0) {
  failed = true;
  console.error("Built output imports Solid 1.x subpaths that no longer exist:\n");
  for (const f of distFailures) console.error(`  - ${f}`);
  console.error(
    '\nThese packages would fail to import under Solid 2.0 (ERR_PACKAGE_PATH_NOT_EXPORTED). Check that the JSX transform uses `moduleName: "@solidjs/web"`.\n',
  );
}

if (undeclaredFailures.length > 0) {
  failed = true;
  console.error("Built output imports packages the manifest does not declare:\n");
  for (const f of undeclaredFailures) console.error(`  - ${f}`);
  console.error(
    "\nAdd the package to `dependencies` (or `peerDependencies`), otherwise consumers can't resolve it.\n",
  );
}

if (exportsFailures.length > 0) {
  failed = true;
  console.error("Broken `exports` maps:\n");
  for (const f of exportsFailures) console.error(`  - ${f}`);
  console.error(
    '\nPoint every condition at a file the build emits. Packages with DOM JSX need "worker"/"deno"/"node" -> "./dist/server/index.js" (and "browser" -> "./dist/index.js" before "node"), see packages/virtual/package.json.\n',
  );
}

if (bundledFailures.length > 0) {
  failed = true;
  console.error("Built output bundles dependency code:\n");
  for (const f of bundledFailures) console.error(`  - ${f}`);
  console.error(
    '\nThe build inlines imports of packages that are not dependencies or peerDependencies. Declare them (e.g. `"@solidjs/web": "catalog:peer"`) so they stay external.\n',
  );
}

fs.rmSync(tmpDir, { recursive: true, force: true });
if (failed) process.exit(1);

console.log(
  `Verified ${checked.length} packed packages (${packed.length - checked.length} unmigrated skipped): no unresolved workspace protocols, no removed Solid subpaths, no undeclared imports or bundled dependencies in dist, no broken exports maps.`,
);
