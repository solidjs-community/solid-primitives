import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { flush } from "solid-js";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// Stub navigator.permissions with a "granted" status the test delivers synchronously after
// hydration (a bare thenable, so no microtask is needed inside `inspect`). Vitest runs files in
// one worker (isolate: false), so restore the previous value afterwards.
let deliver: ((s: unknown) => void) | undefined;
const status = {
  state: "granted" as PermissionState,
  addEventListener() {},
  removeEventListener() {},
};
const hadPermissions = "permissions" in navigator;
const originalPermissions = (navigator as any).permissions;
beforeAll(() => {
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: {
      query: () => ({
        then(cb: (s: unknown) => void) {
          deliver = cb;
          return { catch() {} };
        },
      }),
    },
  });
});
afterAll(() => {
  if (hadPermissions)
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: originalPermissions,
    });
  else delete (navigator as any).permissions;
});

const imports = `import { createPermission } from "@solid-primitives/permission";`;

// The server returns a stub and creates no reactive nodes; the client's status effect must be
// transparent so it doesn't shift the hydration ids of later siblings (#1181).
const cases: [string, string][] = [
  ["createPermission(name)", `createPermission("microphone");`],
  ["createPermission(descriptor)", `createPermission({ name: "geolocation" });`],
];

describe("permission hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup) =>
    expectPrimitiveHydrates({ imports, setup }, import.meta.dirname),
  );

  it("reads the server's 'unknown' while hydrating, then the queried state", () =>
    expectPrimitiveHydrates(
      {
        imports: `import { untrack } from "solid-js";\n${imports}`,
        setup: `const permission = createPermission("microphone");
  (globalThis as any).__permission = permission;
  (globalThis as any).__permissionHydrating = untrack(permission);`,
        body: `<b id="value">{permission()}</b>`,
        inspect: container => {
          const g = globalThis as any;
          const permission = g.__permission as () => string;
          const hydrating = g.__permissionHydrating;
          delete g.__permission;
          delete g.__permissionHydrating;
          expect(hydrating).toBe("unknown");
          expect(container.querySelector("#value")!.textContent).toBe("unknown");
          deliver!(status);
          flush();
          expect(permission()).toBe("granted");
          expect(container.querySelector("#value")!.textContent).toBe("granted");
        },
      },
      import.meta.dirname,
    ));

  // A streamed <Loading> boundary can still be hydrating after the query resolves. Until hydration
  // settles every read must return the server's "unknown". `holdHydration` keeps hydration in
  // progress, as a pending boundary does.
  it("keeps reading 'unknown' while hydration is held, even once the query resolved", async () => {
    try {
      await expectPrimitiveHydrates(
        {
          imports: `import { sharedConfig } from "solid-js";\n${imports}`,
          setup: `(globalThis as any).__releaseHydration = (sharedConfig as any).holdHydration?.();
  const permission = createPermission("microphone");
  (globalThis as any).__permission = permission;`,
          body: `<b id="value">{permission()}</b>`,
          inspect: container => {
            const g = globalThis as any;
            const permission = g.__permission as () => string;
            delete g.__permission;
            deliver!(status);
            flush();
            expect(permission()).toBe("unknown");
            expect(container.querySelector("#value")!.textContent).toBe("unknown");
            g.__releaseHydration();
            delete g.__releaseHydration;
            flush();
            expect(permission()).toBe("granted");
            expect(container.querySelector("#value")!.textContent).toBe("granted");
          },
        },
        import.meta.dirname,
      );
    } finally {
      // Never leave hydration held for the rest of the worker (isolate: false).
      (globalThis as any).__releaseHydration?.();
      delete (globalThis as any).__releaseHydration;
    }
  });

  // A permission created outside hydration (a module-level root runs before hydrate()) whose query
  // resolves while a streamed boundary is still hydrating must keep the server's "unknown" too.
  it("a permission created before hydration reads 'unknown' while hydration is held", async () => {
    try {
      await expectPrimitiveHydrates(
        {
          imports: `import { createRoot, sharedConfig } from "solid-js";
${imports}
const permission = createRoot(() => createPermission("microphone"));`,
          setup: `(globalThis as any).__releaseHydration = (sharedConfig as any).holdHydration?.();
  (globalThis as any).__permission = permission;`,
          body: `<b id="value">{permission()}</b>`,
          inspect: container => {
            const g = globalThis as any;
            const permission = g.__permission as () => string;
            delete g.__permission;
            deliver!(status);
            flush();
            expect(permission()).toBe("unknown");
            expect(container.querySelector("#value")!.textContent).toBe("unknown");
            g.__releaseHydration();
            delete g.__releaseHydration;
            flush();
            expect(permission()).toBe("granted");
            expect(container.querySelector("#value")!.textContent).toBe("granted");
          },
        },
        import.meta.dirname,
      );
    } finally {
      (globalThis as any).__releaseHydration?.();
      delete (globalThis as any).__releaseHydration;
    }
  });
});
