import { afterEach, describe, test, expect, vi } from "vitest";
import { createMemo, createRoot, flush, onCleanup, untrack } from "solid-js";
import { createMachine } from "../src/index.js";

afterEach(() => vi.useRealTimers());

describe("createMachine", () => {
  test("switches state", () =>
    createRoot(() => {
      const state = createMachine<{
        idle: { value: "foo" };
        loading: { value: "bar" };
      }>({
        initial: "idle",
        states: {
          idle: () => "foo",
          loading: () => "bar",
        },
      });
      const memo = createMemo(() => {
        // track only the signal
        const v = state();
        return untrack(() => ({ ...v }));
      });

      expect(state.type).toBe("idle");
      expect(state.value).toBe("foo");
      expect(state.type).toBe(memo().type);
      expect(state.value).toBe(memo().value);

      // @ts-expect-error need to check if state is idle
      state.to.loading();
      flush();

      expect(state.type).toBe("loading");
      expect(state.value).toBe("bar");
      expect(state.type).toBe(memo().type);
      expect(state.value).toBe(memo().value);

      if (state.type === "loading") {
        // @ts-expect-error can't go from loading to loading
        state.to.loading();

        state.to.idle();
      }
      flush();

      expect(state.type).toBe("idle");
      expect(state.value).toBe("foo");
      expect(state.type).toBe(memo().type);
      expect(state.value).toBe(memo().value);
    }));

  test("switches state with input", () => {
    createRoot(() => {
      const state = createMachine<{
        idle: { input: string; value: any };
        loading: { input: number; value: any };
      }>({
        initial: {
          type: "idle",
          input: "foo",
        },
        states: {
          idle: i => i,
          loading: i => i,
        },
      });

      expect(state.type).toBe("idle");
      expect(state.value).toBe("foo");

      if (state.type === "idle") {
        state.to.loading(1);
      }
      flush();

      expect(state.type).toBe("loading");
      expect(state.value).toBe(1);

      if (state.type === "loading") {
        state.to.idle("a");
        state.to.idle("b");
      }
      flush();

      expect(state.type).toBe("idle");
      expect(state.value).toBe("a");
    });
  });

  test("switches state from the callback", () => {
    createRoot(() => {
      const state = createMachine<{
        idle: { value: "foo" };
        loading: { value: "bar" };
      }>({
        initial: "idle",
        states: {
          idle: (input, to) => {
            to.loading();
            return "foo";
          },
          loading: () => "bar",
        },
      });

      flush();

      expect(state.type).toBe("loading");
      expect(state.value).toBe("bar");

      if (state.type === "loading") {
        state.to.idle();
      }
      flush();

      expect(state.type).toBe("loading");
      expect(state.value).toBe("bar");
    });
  });

  test("switches state from the callback after it returned", () => {
    vi.useFakeTimers();
    createRoot(dispose => {
      const state = createMachine<{
        idle: { value: "foo"; to: "loading" };
        loading: { input: number; value: "bar"; to: "idle" };
      }>({
        initial: "idle",
        states: {
          idle: () => "foo",
          loading(input, to) {
            setTimeout(() => to("idle"), input);
            return "bar";
          },
        },
      });

      if (state.type === "idle") {
        state.to.loading(1000);
      }
      flush();

      expect(state.type).toBe("loading");
      expect(state.value).toBe("bar");

      vi.advanceTimersByTime(1000);
      flush();

      expect(state.type).toBe("idle");
      expect(state.value).toBe("foo");

      dispose();
    });
  });

  test("switches state from a function returned by the callback", () => {
    createRoot(dispose => {
      const state = createMachine<{
        red: { value: { NEXT: () => void }; to: "yellow" };
        yellow: { value: { NEXT: () => void }; to: "red" };
      }>({
        initial: "red",
        states: {
          red: (_, next) => ({ NEXT: () => next.yellow() }),
          yellow: (_, next) => ({ NEXT: () => next.red() }),
        },
      });

      state.value.NEXT();
      flush();
      expect(state.type).toBe("yellow");

      state.value.NEXT();
      flush();
      expect(state.type).toBe("red");

      dispose();
    });
  });

  test("cleanup on switch", () => {
    createRoot(dispose => {
      const cleanups = {
        idle: vi.fn(),
        loading: vi.fn(),
      };

      const state = createMachine<{
        idle: {};
        loading: {};
      }>({
        initial: "idle",
        states: {
          idle: () => {
            onCleanup(cleanups.idle);
          },
          loading: () => {
            onCleanup(cleanups.loading);
          },
        },
      });

      expect(state.type).toBe("idle");
      expect(cleanups.idle).not.toHaveBeenCalled();
      expect(cleanups.loading).not.toHaveBeenCalled();

      if (state.type === "idle") {
        state.to.loading();
      }
      flush();

      expect(state.type).toBe("loading");
      expect(cleanups.idle).toHaveBeenCalledOnce();
      expect(cleanups.loading).not.toHaveBeenCalled();

      if (state.type === "loading") {
        state.to.idle();
      }
      flush();

      expect(state.type).toBe("idle");
      expect(cleanups.idle).toHaveBeenCalledOnce();
      expect(cleanups.loading).toHaveBeenCalledOnce();

      dispose();

      expect(cleanups.idle).toHaveBeenCalledTimes(2);
      expect(cleanups.loading).toHaveBeenCalledTimes(1);
    });
  });
});
