import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, majorOf, type Input } from "./check-solid-peer-major.ts";

const base: Input = {
  name: "@solid-primitives/timer",
  version: "1.5.0",
  solidPeer: "^2.0.0",
  published: { version: "1.4.4", solidPeer: "^1.6.12" },
  pendingBumps: [],
};

test("majorOf reads the first number of a range", () => {
  assert.equal(majorOf("^2.0.0"), 2);
  assert.equal(majorOf("^2.0.0-beta.15"), 2);
  assert.equal(majorOf("^1.6.12"), 1);
  assert.equal(majorOf(undefined), undefined);
});

test("flags a Solid 1 to Solid 2 peer change without a major bump", () => {
  const message = evaluate(base);
  assert.match(message!, /moves from \^1\.6\.12 \(published 1\.4\.4\) to \^2\.0\.0/);
  assert.match(message!, /"@solid-primitives\/timer": major/);
});

test("passes with a pending major changeset", () => {
  assert.equal(evaluate({ ...base, pendingBumps: ["patch", "major"] }), undefined);
});

test("passes when the version is already a new major", () => {
  assert.equal(evaluate({ ...base, version: "2.0.0" }), undefined);
});

test("passes when the peer major is unchanged", () => {
  const published = { version: "1.5.0", solidPeer: "^2.0.0" };
  assert.equal(evaluate({ ...base, published }), undefined);
});

test("passes for a package that is not published yet", () => {
  assert.equal(evaluate({ ...base, published: undefined }), undefined);
});

test("ignores packages without a solid-js peer on either side", () => {
  assert.equal(evaluate({ ...base, solidPeer: undefined }), undefined);
  assert.equal(
    evaluate({ ...base, published: { version: "1.4.4", solidPeer: undefined } }),
    undefined,
  );
});
