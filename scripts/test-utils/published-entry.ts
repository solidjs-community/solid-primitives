/**
 * Runs an ES module snippet in a real `node` subprocess from a package's directory, so that
 * `import("@solid-primitives/<pkg>")` resolves through the package's own `exports` map to its
 * built `dist` (exactly what an npm consumer gets), not to workspace `src`.
 *
 * Per-package `test/server.test.ts` files run under this monorepo's `@solid-primitives/source`
 * resolve condition, so they never load the published build. That hid a whole class of bugs:
 * a DOM-compiled `dist` that calls `template(...)` at module scope throws "Client-only API
 * called on the server side" the moment it is imported on the server, while every
 * source-resolved SSR test still passes.
 *
 * Requires a current build (`pnpm -w build`); CI builds before testing. Wrap suites in
 * `describe.skipIf(!hasPublishedBuild(packageDir))` so a fresh checkout can still run the
 * source-only tests; on CI a missing build is a failure, not a skip.
 *
 * @param packageDir absolute path of the package (the subprocess's cwd)
 * @param code ES module source; whatever it writes to stdout is returned
 * @param conditions extra `--conditions` passed to node (it always applies `node` and `import`)
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Whether `packageDir` has a server build to import. Always `true` on CI, so a broken or missing
 * build fails the suite there instead of silently skipping it.
 */
export function hasPublishedBuild(packageDir: string): boolean {
  return !!process.env.CI || existsSync(join(packageDir, "dist", "server", "index.js"));
}

export function runPublishedEntry(
  packageDir: string,
  code: string,
  conditions: readonly string[] = [],
): string {
  return execFileSync(
    process.execPath,
    [...conditions.map(c => `--conditions=${c}`), "--input-type=module", "-e", code],
    { cwd: packageDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
}
