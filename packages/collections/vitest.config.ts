import { defineConfig } from "vitest/config";
import { transformWithOxc } from "vite";
import { fileURLToPath } from "node:url";
import { transformAsync } from "@solidjs/compiler";
const serverTests = [
  "test/collections-server.test.ts",
  "test/collections-shallow-server.test.ts",
  "test/collections-render.test.tsx",
  "test/weak-render.test.tsx",
];
export default defineConfig(({ mode }) => ({
  root: fileURLToPath(new URL("./", import.meta.url)),
  plugins: [
    {
      name: "collection-test-jsx",
      enforce: "pre",
      async transform(code, id) {
        if (!id.endsWith(".tsx") || id.includes("node_modules")) return;
        // The Solid compiler leaves TypeScript syntax in place, so strip types afterwards.
        const compiled = await transformAsync(code, {
          filename: id,
          moduleName: "@solidjs/web",
          generate: mode === "ssr" ? "ssr" : "dom",
          hydratable: true,
        });
        return transformWithOxc(compiled.code!, id, { lang: "tsx", target: "esnext" });
      },
    },
  ],
  resolve: {
    conditions: ["@solid-primitives/source", mode === "ssr" ? "node" : "browser", "development"],
  },
  // Vitest evaluates inlined dependencies through Vite's SSR pipeline.
  ssr: {
    resolve: {
      conditions: ["@solid-primitives/source", mode === "ssr" ? "node" : "browser", "development"],
    },
  },
  test: {
    include: mode === "ssr" ? serverTests : ["test/*.test.{ts,tsx}"],
    exclude: mode === "ssr" ? [] : serverTests,
    // Resolve runtime exports with this suite's client/server conditions.
    server: { deps: { inline: ["solid-js", "@solidjs/signals", "@solidjs/web"] } },
    // Codec lifetime checks require real GC in an isolated process.
    pool: "forks",
    execArgv: ["--expose-gc"],
    maxWorkers: 1,
    minWorkers: 1,
  },
}));
