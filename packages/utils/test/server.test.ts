import {
  afterHydration,
  createHydratableSignal,
  createServerSafeSignal,
  readClientOnly,
} from "../src/index.js";
import { createComponent, createMemo, Loading } from "solid-js";
import { renderToStream, renderToString } from "@solidjs/web";
import { describe, expect, test, vi } from "vitest";

describe("API doesn't break in SSR", () => {
  test("createHydratableSignal() - SSR", () => {
    const [state, setState] = createHydratableSignal("server", () => "client");
    expect(state()).toEqual("server");
    expect(setState).toBeInstanceOf(Function);
  });

  test("afterHydration() never runs on the server", async () => {
    const fn = vi.fn();
    afterHydration(fn);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("createServerSafeSignal", () => {
  test("is a plain box on the server: value and updater writes, no signal involved", () => {
    const [count, setCount] = createServerSafeSignal(0);
    expect(count()).toBe(0);
    expect(setCount(5)).toBe(5);
    expect(count()).toBe(5);
    expect(setCount(c => c + 1)).toBe(6);
    expect(count()).toBe(6);
  });
});

describe("readClientOnly", () => {
  const inLoading = (read: () => unknown) =>
    createComponent(Loading, {
      fallback: "pending",
      get children() {
        return (() => String(read())) as any;
      },
    });

  test("renders the <Loading> fallback with renderToString", () => {
    expect(renderToString(() => inLoading(readClientOnly))).toContain("pending");
  });

  test("renders the <Loading> fallback with renderToStream", async () => {
    const html = await (renderToStream(() =>
      inLoading(readClientOnly),
    ) as unknown as Promise<string>);
    expect(html).toContain("pending");
  });

  test("keeps a component-body memo pending until it's read inside <Loading>", async () => {
    const app = () => {
      const value = createMemo(() => readClientOnly());
      return inLoading(value);
    };
    expect(renderToString(app)).toContain("pending");
    expect(await (renderToStream(app) as unknown as Promise<string>)).toContain("pending");
  });

  test("throws Solid's boundary diagnostic when read outside <Loading>", () => {
    expect(() => renderToString(() => String(readClientOnly()))).toThrow(
      "ASYNC_OUTSIDE_LOADING_BOUNDARY",
    );
    expect(() =>
      renderToString(() => {
        const value = createMemo(() => readClientOnly());
        return String(value());
      }),
    ).toThrow("ASYNC_OUTSIDE_LOADING_BOUNDARY");
  });
});
