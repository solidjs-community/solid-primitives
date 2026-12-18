import { describe, it, expect } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// The server returns stubs and creates no reactive nodes; on the client these create none that
// take a hydration id (plain signals and stores, transparent effects in drag-drop), so the
// elements after them keep their ids (#1181).
const imports = `import {
  createDropzone,
  dropzone,
  createFilePicker,
  createFileUploader,
  fileUploader,
} from "@solid-primitives/upload";`;

describe("upload hydration", () => {
  it("createDropzone reads the server's values and tracks drags on the hydrated element", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const zone = createDropzone();`,
        body: `<div id="z" ref={zone.ref}>{String(zone.isDragging())}|{zone.files().length}</div>`,
        inspect: container => {
          const el = container.querySelector<HTMLElement>("#z")!;
          expect(el.textContent).toBe("false|0");
          el.dispatchEvent(new Event("dragenter", { bubbles: true }));
          flush();
          expect(el.textContent).toBe("true|0");
        },
      },
      import.meta.dirname,
    ));

  it("dropzone (ref factory)", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const zone = dropzone();`,
        body: `<div id="z" ref={zone}>{String(zone.isDragging())}</div>`,
        inspect: container => expect(container.querySelector("#z")!.textContent).toBe("false"),
      },
      import.meta.dirname,
    ));

  it("createFileUploader reads the server's values", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const uploader = createFileUploader(async () => "ok");`,
        body: `<b id="v">{uploader.status()} {uploader.progress().percentage} {uploader.files.length}</b>`,
        inspect: container => expect(container.querySelector("#v")!.textContent).toBe("idle 0 0"),
      },
      import.meta.dirname,
    ));

  it("createFileUploader without reading anything", () =>
    expectPrimitiveHydrates(
      { imports, setup: `createFileUploader(async () => "ok");` },
      import.meta.dirname,
    ));

  it("createFilePicker", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const picker = createFilePicker();`,
        body: `<b>{picker.files().length}</b>`,
      },
      import.meta.dirname,
    ));

  it("fileUploader (ref factory)", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { createSignal } from "solid-js";\n${imports}`,
        setup: `const [, setFiles] = createSignal<any[]>([]);
  const ref = fileUploader({ userCallback: () => {}, setFiles });`,
        body: `<input type="file" ref={ref} />`,
      },
      import.meta.dirname,
    ));
});
