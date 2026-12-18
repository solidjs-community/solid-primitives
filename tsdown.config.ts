// tsdown.config.ts
import * as fs from "node:fs";
import * as path from "node:path";
import { defineConfig, type UserConfig } from "tsdown";
import solid from "unplugin-solid/rolldown";
import { UNMIGRATED_PACKAGES } from "./scripts/utils/unmigrated-packages.ts";

const WORKSPACE_EXCLUDE = [
  "site",
  "template",
  "packages/storage/tauri-storage",
  // still on Solid 1.x until migrated (see scripts/utils/unmigrated-packages.ts)
  ...UNMIGRATED_PACKAGES.map(name => `packages/${name}`),
  "**/node_modules/**",
  "**/dist/**",
  "**/test?(s)/**",
  "**/t?(e)mp/**",
];

/** Output directory (inside each package) of the server build. */
const SERVER_OUT_DIR = "dist/server";

/**
 * Packages whose JSX creates DOM elements. Their DOM build calls `template(...)` at module scope,
 * which throws on the server ("Client-only API called on the server side"), so they also get a
 * server (`generate: "ssr"`) build in `dist/server`. A package opts in by pointing the export
 * conditions `@solidjs/web` uses for its own server build (`worker`, `deno`, `node`) at
 * `./dist/server/*` in its `exports` map, so that map is the single source of truth for which
 * packages are built here.
 */
const SERVER_BUILD_PACKAGES = fs
  .readdirSync(path.join(import.meta.dirname, "packages"), { withFileTypes: true })
  .filter(entry => entry.isDirectory() && !UNMIGRATED_PACKAGES.includes(entry.name))
  .map(entry => `packages/${entry.name}`)
  .filter(dir => {
    const manifest = path.join(import.meta.dirname, dir, "package.json");
    if (!fs.existsSync(manifest)) return false;
    const { exports } = JSON.parse(fs.readFileSync(manifest, "utf8"));
    return JSON.stringify(exports ?? {}).includes(`"./${SERVER_OUT_DIR}/`);
  });

const solidPlugin = (generate: "dom" | "ssr") =>
  solid({
    solid: {
      // Solid 2.0 moved the DOM runtime out of `solid-js/web`. Pin it explicitly so a
      // plugin/dependency default can never emit imports of the removed path again
      // (see https://github.com/solidjs-community/solid-primitives/issues/1098).
      moduleName: "@solidjs/web",
      generate,
      hydratable: false,
    },
  });

const shared = {
  format: ["esm" as const],
  target: "esnext",
  platform: "neutral" as const,
  unbundle: true,

  deps: {
    skipNodeModulesBundle: true,
    neverBundle: [/^node:/, /^@solid-primitives\//],
  },
};

const domBuild: UserConfig = {
  ...shared,
  outDir: "dist",
  dts: true,
  clean: true,

  plugins: [solidPlugin("dom")],

  outputOptions(outputOptions) {
    outputOptions.postBanner = chunk => {
      if (!chunk.isEntry) return "";

      const dtsPath = `./${chunk.fileName.replace(/\.js$/, ".d.ts").split("/").at(-1)}`;
      return `/* @ts-self-types="${dtsPath}" */`;
    };

    return outputOptions;
  },

  workspace: {
    include: ["packages/*"],
    exclude: WORKSPACE_EXCLUDE,
  },
};

const serverBuild: UserConfig = {
  ...shared,
  // The per-package `tsdown` field is not merged here (it would reset `outDir` to `dist`), so the
  // entry it declares is repeated. Types come from the DOM build's `dist/*.d.ts`. Cleaning is left
  // to the DOM build: tsdown cleans every config's output once, before any build starts, and the
  // DOM build's `clean: true` already wipes the whole `dist`.
  entry: "src/**/*.{ts,tsx}",
  outDir: SERVER_OUT_DIR,
  dts: false,
  clean: false,

  plugins: [solidPlugin("ssr")],

  workspace: {
    include: SERVER_BUILD_PACKAGES,
    exclude: WORKSPACE_EXCLUDE,
    config: false,
  },
};

export default defineConfig(
  SERVER_BUILD_PACKAGES.length > 0 ? [domBuild, serverBuild] : [domBuild],
);
