import { describe, it, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import { Show, untrack } from "solid-js";
import { createSyncFileSystem, makeVirtualFileSystem } from "@solid-primitives/filesystem";`;

// An isomorphic adapter (a virtual file system seeded with the same data on both sides) reads
// the same values on the server and the client. A sync read made while rendering must return
// that value on its first call while hydrating, as it does on the server (#1181).
const setup = `const fs = createSyncFileSystem(makeVirtualFileSystem({ a: { b: "hi" } }));`;

const record = (name: string, read: string) =>
  `(globalThis as any).${name} = untrack(() => ${read});`;
const take = (name: string) => {
  const g = globalThis as any;
  const value = g[name];
  delete g[name];
  return value;
};

describe("filesystem hydration: sync reads during render", () => {
  it("readFile decides structure as on the server", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `${setup}
  ${record("__fsReadFile", `fs.readFile("a/b")`)}`,
        body: `<Show when={fs.readFile("a/b")} fallback={<em id="value">none</em>}>
        <strong id="value">found</strong>
      </Show>`,
        inspect: container => {
          expect(take("__fsReadFile")).toBe("hi");
          expect(container.querySelector("#value")!.tagName).toBe("STRONG");
        },
      },
      import.meta.dirname,
    ));

  it("getType reads the server's value", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `${setup}
  ${record("__fsGetType", `fs.getType("a")`)}`,
        body: `<b id="value">{String(fs.getType("a"))}</b>`,
        inspect: container => {
          expect(take("__fsGetType")).toBe("dir");
          expect(container.querySelector("#value")!.textContent).toBe("dir");
        },
      },
      import.meta.dirname,
    ));

  it("readdir reads the server's listing (and doesn't loop)", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `${setup}
  ${record("__fsReaddir", `fs.readdir("a")`)}`,
        body: `<b id="value">{JSON.stringify(fs.readdir("a"))}</b>`,
        inspect: container => {
          expect(take("__fsReaddir")).toEqual(["b"]);
          expect(container.querySelector("#value")!.textContent).toBe('["b"]');
        },
      },
      import.meta.dirname,
    ));
});
