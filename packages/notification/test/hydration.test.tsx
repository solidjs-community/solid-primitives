import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// jsdom has neither the Notifications API nor navigator.permissions. Stub both so the client takes
// its supported path (the server never does). Vitest runs files in one worker (isolate: false), so
// restore the previous values afterwards.
const hadNotification = "Notification" in globalThis;
const originalNotification = (globalThis as any).Notification;
const hadPermissions = "permissions" in navigator;
const originalPermissions = (navigator as any).permissions;
beforeAll(() => {
  (globalThis as any).Notification = class extends EventTarget {
    static permission = "granted";
    static requestPermission = () => Promise.resolve("granted");
    close() {}
  };
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    // Never resolves: the permission value is covered by @solid-primitives/permission's tests.
    value: { query: () => new Promise(() => {}) },
  });
});
afterAll(() => {
  if (hadNotification) (globalThis as any).Notification = originalNotification;
  else delete (globalThis as any).Notification;
  if (hadPermissions)
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: originalPermissions,
    });
  else delete (navigator as any).permissions;
});

const imports = `import { createNotification, createNotificationPermission } from "@solid-primitives/notification";`;

// The server returns stubs and creates no reactive nodes; every node the client creates is
// transparent or takes no id (#1181).
const cases: [string, string][] = [
  ["createNotification", `createNotification("title", { body: "body" });`],
  ["createNotification with accessors", `createNotification(() => "title", () => ({}));`],
  ["createNotificationPermission", `createNotificationPermission();`],
];

describe("notification hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );
});

describe("notification hydration: values read during render", () => {
  it("createNotificationPermission reads 'unknown', as on the server", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const { permission } = createNotificationPermission();`,
        body: `<b id="value">{permission()}</b>`,
        inspect: container => {
          expect(container.querySelector("#value")!.textContent).toBe("unknown");
        },
      },
      import.meta.dirname,
    ));

  // The server can't know whether the browser supports notifications, so `supported` reads the
  // server's `false` while hydrating and switches to the client's value once hydration settles.
  it("createNotification's supported reads false while hydrating, then true", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { Show, untrack } from "solid-js";\n${imports}`,
        setup: `const n = createNotification("title");
  (globalThis as any).__notificationSupported = untrack(() => n.supported);
  (globalThis as any).__notification = n;`,
        body: `<Show when={n.supported} fallback={<i id="unsupported">no</i>}><button id="show">show</button></Show>`,
        inspect: container => {
          const g = globalThis as any;
          const hydrating = g.__notificationSupported;
          const n = g.__notification as { supported: boolean };
          delete g.__notificationSupported;
          delete g.__notification;
          expect(hydrating).toBe(false);
          expect(container.querySelector("#unsupported")).toBeNull();
          expect(container.querySelector("#show")).not.toBeNull();
          expect(n.supported).toBe(true);
        },
      },
      import.meta.dirname,
    ));
});

// Created outside hydration (a module-level root runs before hydrate()), `supported` must still
// read the server's `false` while hydrating, then switch once hydration ends.
describe("notification hydration: created before hydration", () => {
  it("createNotification's supported reads false while hydrating, then true", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { Show, createRoot } from "solid-js";\n${imports}\nconst n = createRoot(() => createNotification("title"));`,
        setup: ``,
        body: `<b id="text">{String(n.supported)}</b>
      <Show when={n.supported} fallback={<i id="unsupported">no</i>}><button id="show">show</button></Show>`,
        inspect: container => {
          expect(container.querySelector("#text")!.textContent).toBe("true");
          expect(container.querySelector("#unsupported")).toBeNull();
          expect(container.querySelector("#show")).not.toBeNull();
        },
      },
      import.meta.dirname,
    ));
});
