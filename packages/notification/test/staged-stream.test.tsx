import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectInvariant, runReaderScenario } from "../../../scripts/test-utils/reader-scenario.ts";

// jsdom has no Notifications API: stub it so the client takes its supported path (the server, a
// real node process, never does). Restore it afterwards (isolate: false).
const hadNotification = "Notification" in globalThis;
const originalNotification = (globalThis as any).Notification;
beforeAll(() => {
  (globalThis as any).Notification = class extends EventTarget {
    static permission = "granted";
    static requestPermission = () => Promise.resolve("granted");
    close() {}
  };
});
afterAll(() => {
  if (hadNotification) (globalThis as any).Notification = originalNotification;
  else delete (globalThis as any).Notification;
});

const server = "false";
const live = "true";
const module = `import { createNotification } from "@solid-primitives/notification";`;
const shared = `const n = createNotification("title");
  const read = () => n.supported;
  const makeLateRead = () => () => n.supported;`;

// `createNotification`'s `supported`, served to an interactive shell and two streamed boundaries,
// against a real, staged stream (scripts/test-utils/reader-scenario.ts). The server renders
// `false`; a supporting browser's value is `true` from the start, so there's no `makeLive`.
describe("notification hydration value invariant (staged stream)", () => {
  it("one createNotification shared by the shell and the boundaries holds it", async () => {
    const report = await runReaderScenario(
      { module, setup: shared, setupRead: false },
      import.meta.dirname,
    );
    await expectInvariant(report, { server, live });
  });

  // An untracked read in a late boundary's component body makes Solid discard the claimed DOM
  // and render the boundary again (right values, no warning). Pinned; see #1199.
  it("pinned: a shared createNotification with an untracked setup read re-renders the late boundaries", async () => {
    const report = await runReaderScenario({ module, setup: shared }, import.meta.dirname);
    expect(report.consoleMessages).toEqual([]);
    expect(report.shell).toEqual({
      reusedServerNode: true,
      textWhilePending: live,
      clickWhilePending: live,
    });
    for (const name of ["a", "b"] as const) {
      expect(report[name].reads[0]).toEqual([true, server]);
      expect(report[name].reusedServerNode).toBe(false);
      expect(report[name].textAfterResume).toBe(live);
    }
    expect(report.final).toEqual({ shell: live, a: live, b: live, click: live });
  });

  // Created in each boundary, `supported` switches once that boundary's claim ends, while the
  // later one is still streaming.
  for (const setupRead of [true, false])
    it(`a createNotification per boundary holds it (setup read: ${setupRead})`, async () => {
      const report = await runReaderScenario(
        {
          module,
          setup: `const n = createNotification("title");
  const read = () => n.supported;
  const makeLateRead = () => {
    const m = createNotification("late");
    return () => m.supported;
  };`,
          setupRead,
        },
        import.meta.dirname,
      );
      await expectInvariant(report, { server, live });
    });

  // Created before hydrate() (a module-level root), `supported` can only learn that a reader
  // was served the server's value when hydration ends, which waits for every streamed boundary:
  // while they are pending, the shell's text and boundary `a` keep `false` (a click reads
  // `true`). Pinned; a per-reader view is tracked in #1199.
  it("pinned: a createNotification from a module-level root switches only once the page has hydrated", async () => {
    const report = await runReaderScenario(
      {
        module: `import { createRoot } from "solid-js";
${module}
const n = createRoot(() => createNotification("title"));`,
        setup: `const read = () => n.supported;
  const makeLateRead = () => () => n.supported;`,
        setupRead: false,
      },
      import.meta.dirname,
    );
    expect(report.consoleMessages).toEqual([]);
    expect(report.shell).toEqual({
      reusedServerNode: true,
      textWhilePending: server,
      clickWhilePending: live,
    });
    expect(report.a.reads).toEqual([[true, server]]);
    expect(report.a.textAfterResume).toBe(server);
    expect(report.b.reads[0]).toEqual([true, server]);
    expect(report.b.textAfterResume).toBe(live);
    expect(report.final).toEqual({ shell: live, a: live, b: live, click: live });
  });
});
