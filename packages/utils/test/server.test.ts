import {
  afterHydration,
  createHydratableSignal,
  createServerSafeSignal,
  onClientSettled,
  createHydrationSettled,
} from "../src/index.js";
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

  test("createHydrationSettled() is true on the server (no hydration in progress)", () => {
    expect(createHydrationSettled()()).toBe(true);
  });

  test("onClientSettled() never runs on the server", async () => {
    const fn = vi.fn();
    onClientSettled(fn);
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
