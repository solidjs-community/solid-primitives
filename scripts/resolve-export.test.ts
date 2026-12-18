import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveRootExport } from "./utils/resolve-export.ts";

const node = new Set(["node", "import"]);
const worker = new Set(["worker", "import"]);

const ordered = {
  import: {
    "@solid-primitives/source": "./src/index.ts",
    types: "./dist/index.d.ts",
    worker: "./dist/server/index.js",
    browser: "./dist/index.js",
    deno: "./dist/server/index.js",
    node: "./dist/server/index.js",
    default: "./dist/index.js",
  },
};

test("picks the server build when its condition comes before default", () => {
  assert.equal(resolveRootExport(ordered, node), "./dist/server/index.js");
  assert.equal(resolveRootExport(ordered, worker), "./dist/server/index.js");
});

test("an earlier default shadows later server conditions", () => {
  const shadowed = {
    import: {
      default: "./dist/index.js",
      worker: "./dist/server/index.js",
      deno: "./dist/server/index.js",
      node: "./dist/server/index.js",
    },
  };
  assert.equal(resolveRootExport(shadowed, node), "./dist/index.js");
});

test("reads the '.' subpath of a subpath map", () => {
  assert.equal(
    resolveRootExport({ ".": ordered, "./package.json": "./package.json" }, node),
    "./dist/server/index.js",
  );
});

test("plain string and array targets", () => {
  assert.equal(resolveRootExport("./dist/index.js", node), "./dist/index.js");
  assert.equal(resolveRootExport([{ browser: "./b.js" }, "./fallback.js"], node), "./fallback.js");
  assert.equal(resolveRootExport({ browser: "./b.js" }, node), undefined);
});

test("null excludes a matched condition instead of falling through to default", () => {
  const excluded = {
    import: {
      node: null,
      default: "./dist/server/index.js",
    },
  };
  assert.equal(resolveRootExport(excluded, node), undefined);
  assert.equal(resolveRootExport(excluded, worker), "./dist/server/index.js");
  assert.equal(resolveRootExport([null, "./fallback.js"], node), "./fallback.js");
  assert.equal(resolveRootExport([{ node: null }, "./fallback.js"], node), "./fallback.js");
});
