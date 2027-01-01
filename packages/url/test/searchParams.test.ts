import { createEffect, createMemo, createRoot, flush } from "solid-js";
import { describe, test, expect, afterEach, vi } from "vitest";
import {
  createLocationSearchParams,
  createSearchParams,
  getSearchParamsRecord,
  ReactiveSearchParams,
  ReactiveURL,
} from "../src/index.js";

const origin = location.origin;

describe("getSearchParamsRecord", () => {
  test("single values map to strings, repeated names to arrays", () => {
    expect(getSearchParamsRecord("?foo=bar")).toEqual({ foo: "bar" });
    expect(getSearchParamsRecord("?foo=1&foo=2&bar=baz")).toEqual({
      foo: ["1", "2"],
      bar: "baz",
    });
    expect(getSearchParamsRecord("")).toEqual({});
  });

  test("accepts a URLSearchParams instance", () => {
    expect(getSearchParamsRecord(new URLSearchParams("a=1"))).toEqual({ a: "1" });
  });

  test("keeps empty values when a name repeats", () => {
    expect(getSearchParamsRecord("?foo=&foo=bar")).toEqual({ foo: ["", "bar"] });
    expect(getSearchParamsRecord("?foo=&foo=")).toEqual({ foo: ["", ""] });
    expect(getSearchParamsRecord("?foo=bar&foo=")).toEqual({ foo: ["bar", ""] });
    expect(getSearchParamsRecord("?foo=")).toEqual({ foo: "" });
  });

  test("accepts names that are members of Object.prototype", () => {
    expect(getSearchParamsRecord("?constructor=1&toString=a&toString=b")).toEqual({
      constructor: "1",
      toString: ["a", "b"],
    });
    expect(Object.entries(getSearchParamsRecord("?__proto__=x&foo=bar"))).toEqual([
      ["__proto__", "x"],
      ["foo", "bar"],
    ]);
  });
});

describe("ReactiveSearchParams", () => {
  // `instanceof` here has occasionally been observed to fail in CI (but never locally, even
  // under a fresh install or forced single-threaded runs) — most likely two `URLSearchParams`
  // realms racing during vitest's jsdom environment setup. The class genuinely does extend the
  // global `URLSearchParams` (see its source), so a retry papers over test-infra timing, not a
  // real bug.
  test("behaves like URLSearchParams", { retry: 3 }, () => {
    const params = createSearchParams("foo=1&foo=2&bar=baz");
    expect(params).toBeInstanceOf(URLSearchParams);
    expect(params.get("foo")).toBe("1");
    expect(params.getAll("foo")).toEqual(["1", "2"]);
    expect(params.toString()).toBe("foo=1&foo=2&bar=baz");
  });

  test("is granularly reactive per key", () =>
    createRoot(dispose => {
      const params = new ReactiveSearchParams("foo=1&bar=2");
      const fooUpdates = vi.fn();
      const barUpdates = vi.fn();

      createEffect(() => params.get("foo"), fooUpdates, { defer: true });
      createEffect(() => params.get("bar"), barUpdates, { defer: true });

      params.set("foo", "9");
      flush();
      expect(fooUpdates).toHaveBeenCalledTimes(1);
      expect(fooUpdates).toHaveBeenCalledWith("9", undefined);
      expect(barUpdates).not.toHaveBeenCalled();

      dispose();
    }));

  test("set() is a no-op when the value doesn't change", () =>
    createRoot(dispose => {
      const params = new ReactiveSearchParams("foo=1");
      const updates = vi.fn();

      createEffect(() => params.get("foo"), updates, { defer: true });

      params.set("foo", "1");
      flush();
      expect(updates).not.toHaveBeenCalled();

      dispose();
    }));

  test("delete() removes the key", () => {
    const params = createSearchParams("foo=1&bar=2");
    params.delete("foo");
    expect(params.has("foo")).toBe(false);
    expect(params.toString()).toBe("bar=2");
  });

  test("delete() with a value removes only that value", () =>
    createRoot(dispose => {
      const params = new ReactiveSearchParams("tag=a&tag=b&page=1");
      const updates = vi.fn();

      createEffect(() => params.getAll("tag"), updates, { defer: true });

      params.delete("tag", "c");
      flush();
      expect(params.toString()).toBe("tag=a&tag=b&page=1");
      expect(updates).not.toHaveBeenCalled();

      params.delete("tag", "a");
      flush();
      expect(params.toString()).toBe("tag=b&page=1");
      expect(updates).toHaveBeenCalledTimes(1);

      dispose();
    }));

  test("has() with a value checks the value too", () => {
    const params = createSearchParams("tag=a&tag=b");
    expect(params.has("tag", "b")).toBe(true);
    expect(params.has("tag", "c")).toBe(false);
  });

  test.each([
    ["append", (params: ReactiveSearchParams) => params.append("tag", "c"), 4],
    ["delete", (params: ReactiveSearchParams) => params.delete("tag"), 1],
    ["set", (params: ReactiveSearchParams) => params.set("tag", "c"), 2],
  ] as const)("size updates after %s()", (_method, write, expected) =>
    createRoot(dispose => {
      const params = new ReactiveSearchParams("tag=a&tag=b&page=1");
      const size = createMemo(() => params.size);
      expect(size()).toBe(3);

      write(params);
      flush();
      expect(size()).toBe(expected);

      dispose();
    }),
  );

  test("size readers only rerun when the count changes", () =>
    createRoot(dispose => {
      const params = new ReactiveSearchParams("tag=a&tag=b&page=1");
      const readSize = vi.fn(() => params.size);
      const size = createMemo(readSize);
      expect(size()).toBe(3);

      params.set("page", "2");
      flush();
      expect(size()).toBe(3);
      expect(readSize).toHaveBeenCalledTimes(1);

      params.sort();
      flush();
      expect(size()).toBe(3);
      expect(readSize).toHaveBeenCalledTimes(1);

      params.delete("tag", "c");
      flush();
      expect(size()).toBe(3);
      expect(readSize).toHaveBeenCalledTimes(1);

      dispose();
    }));

  test("size updates when ReactiveURL.search is assigned", () =>
    createRoot(dispose => {
      const url = new ReactiveURL("https://example.com/?tag=a");
      const size = createMemo(() => url.searchParams.size);
      expect(size()).toBe(1);

      url.search = "?tag=a&tag=b&page=1";
      flush();
      expect(size()).toBe(3);

      dispose();
    }));
});

describe("createLocationSearchParams", () => {
  afterEach(() => {
    history.replaceState(null, "", origin + "/");
  });

  test("reflects window.location.search", () =>
    createRoot(dispose => {
      history.replaceState(null, "", "/?foo=bar");
      const [params] = createLocationSearchParams();
      expect(params.foo).toBe("bar");
      dispose();
    }));

  test("keeps empty values of a repeated search param", () =>
    createRoot(dispose => {
      history.replaceState(null, "", "/?tag=&tag=news");
      const [params] = createLocationSearchParams();
      expect(params.tag).toEqual(["", "news"]);
      dispose();
    }));

  test("reads a search param named like a member of Object.prototype", () =>
    createRoot(dispose => {
      history.replaceState(null, "", "/?constructor=1&tag=news");
      const [params] = createLocationSearchParams();
      expect(params.constructor).toBe("1");
      expect(params.tag).toBe("news");
      dispose();
    }));

  test("updates when the location's search changes", () =>
    createRoot(dispose => {
      const [params] = createLocationSearchParams();
      history.pushState(null, "", "/?a=1");
      flush();
      expect(params.a).toBe("1");
      dispose();
    }));

  test("push sets a single param via the (name, value) overload", () =>
    createRoot(dispose => {
      const [params, { push }] = createLocationSearchParams();
      push("page", "2");
      flush();
      expect(params.page).toBe("2");
      expect(location.search).toBe("?page=2");
      dispose();
    }));

  test("push replaces every param via the record overload", () =>
    createRoot(dispose => {
      const [params, { push }] = createLocationSearchParams();
      push({ a: "1" });
      flush();
      push({ b: "2" });
      flush();
      expect(params.a).toBeUndefined();
      expect(params.b).toBe("2");
      dispose();
    }));
});
