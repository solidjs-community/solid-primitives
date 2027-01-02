import { describe, expect, it } from "vitest";

import { cookieStorage } from "../src/index.js";

const options = () => {
  const request = new Headers();
  const response = new Headers();
  return {
    getRequestHeaders: () => request,
    getResponseHeaders: () => response,
  };
};

describe("cookieStorage on the server", () => {
  it("writes to the response headers given in the options", () => {
    const opts = options();
    cookieStorage.setItem("a", "1", opts);
    expect(opts.getResponseHeaders().getSetCookie()).toEqual(["a=1"]);
  });

  it("sends one Set-Cookie header per cookie", () => {
    const opts = options();
    const expires = new Date(Date.UTC(2030, 0, 1));
    cookieStorage.setItem("a", "1", { ...opts, expires });
    cookieStorage.setItem("b", "2", opts);
    cookieStorage.setItem("a", "3", opts);
    expect(opts.getResponseHeaders().getSetCookie()).toEqual(["b=2", "a=3"]);
    expect(cookieStorage.getItem("a", opts)).toBe("3");
    expect(cookieStorage.getItem("b", opts)).toBe("2");
  });

  it("reads a request cookie whose value is empty", () => {
    const opts = options();
    opts.getRequestHeaders().set("Cookie", "a=1; empty=");
    expect(cookieStorage.getItem("empty", opts)).toBe("");
    expect(cookieStorage.getItem("a", opts)).toBe("1");
  });

  it("reads the value just written over a request cookie", () => {
    const opts = options();
    opts.getRequestHeaders().set("Cookie", "a=1; b=2");
    cookieStorage.setItem("b", "3", opts);
    expect(cookieStorage.getItem("b", opts)).toBe("3");
  });

  it("keeps the earlier cookie when the new value is rejected", () => {
    const opts = options();
    cookieStorage.setItem("a", "1", opts);
    expect(() => cookieStorage.setItem("a", "bad\nvalue", opts)).toThrow();
    expect(opts.getResponseHeaders().getSetCookie()).toEqual(["a=1"]);
  });
});
