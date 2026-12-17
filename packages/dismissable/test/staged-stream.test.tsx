import { describe, expect, it } from "vitest";
import {
  expectInvariant,
  runReaderScenario,
  type ReaderReport,
} from "../../../scripts/test-utils/reader-scenario.ts";

// `isTop()` read by an interactive shell and two streamed boundaries, against a real, staged
// stream (scripts/test-utils/reader-scenario.ts). The server stub renders `false`; the shell's
// layer registers once the shell has hydrated, so the live value is `true` while both boundaries
// are pending. Tracked reads hold the invariant. A boundary component that also reads the value
// untracked in its body (setup) makes Solid discard the claimed server DOM and render that
// boundary again, silently, with the right values (pinned; see #1199).
const check = async (report: ReaderReport, setupRead: boolean) => {
  if (!setupRead) return expectInvariant(report, { server: "false", live: "true" });
  expect(report.consoleMessages).toEqual([]);
  expect(report.shell.textWhilePending).toBe("true");
  for (const name of ["a", "b"] as const) {
    expect(report[name].reads[0]).toEqual([true, "false"]);
    expect(report[name].reusedServerNode).toBe(false);
    expect(report[name].textAfterResume).toBe("true");
  }
};

const layerElement = `typeof document === "undefined" ? undefined : document.body.appendChild(document.createElement("div"))`;

describe("dismissable hydration value invariant (staged stream)", () => {
  for (const setupRead of [true, false]) {
    it(`createDismissableLayer (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createDismissableLayer } from "@solid-primitives/dismissable";`,
          setup: `const el = ${layerElement};
  const layer = createDismissableLayer({ ref: () => el, onDismiss: () => {} });
  const read = () => String(layer.isTop());
  const makeLateRead = () => read;`,
          setupRead,
        },
        import.meta.dirname,
      );
      try {
        await check(report, setupRead);
      } finally {
        document.body.querySelectorAll(":scope > div:empty").forEach(el => el.remove());
      }
    });

    // A layer created inside a streamed boundary registers once its boundary resumed. Its reader
    // claimed with the server's `false` and must see the layer on top then, without waiting for
    // the later boundary (whose own layer then goes on top).
    it(`a layer created in each boundary reports itself on top once it resumed (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module: `import { createDismissableLayer } from "@solid-primitives/dismissable";`,
          setup: `const read = () => "shell";
  const makeLateRead = () => {
    const el = ${layerElement};
    const layer = createDismissableLayer({ ref: () => el, onDismiss: () => {} });
    return () => String(layer.isTop());
  };`,
          setupRead,
        },
        import.meta.dirname,
      );
      try {
        expect(report.consoleMessages).toEqual([]);
        for (const name of ["a", "b"] as const) {
          expect(report[name].reusedServerNode).toBe(true);
          if (setupRead) expect(report[name].setupRead).toEqual([true, "false"]);
          expect(report[name].reads[0]).toEqual([true, "false"]);
          expect(report[name].textAfterResume).toBe("true");
        }
        expect(report.final).toEqual({ shell: "shell", a: "false", b: "true", click: "shell" });
      } finally {
        document.body.querySelectorAll(":scope > div:empty").forEach(el => el.remove());
      }
    });
  }
});
