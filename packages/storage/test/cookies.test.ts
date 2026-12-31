import { describe, expect, it, vi } from "vitest";

import { cookieStorage } from "../src/index.js";

describe("cookieStorage", () => {
  it("adds/gets/removes an item", () => {
    expect(cookieStorage.getItem("test")).toBe(null);
    cookieStorage.setItem("test", "1");
    expect(cookieStorage.getItem("test")).toBe("1");
    cookieStorage.removeItem("test");
    expect(cookieStorage.getItem("test")).toBe(null);
  });

  describe("serializes options correctly", () => {
    it("all options set", () => {
      const set = vi.spyOn(document, "cookie", "set");
      cookieStorage.setItem("test3", "good", {
        domain: "https://localhost:3000",
        path: "/",
        httpOnly: true,
        secure: true,
        maxAge: 60 * 60 * 24 * 7,
      });
      expect(set).toHaveBeenCalledWith(
        "test3=good; Domain=https://localhost:3000; Path=/; HttpOnly; Secure; Max-Age=604800",
      );
    });
    it("no options set", () => {
      const set = vi.spyOn(document, "cookie", "set");
      cookieStorage.setItem("test3", "good");
      expect(set).toHaveBeenCalledWith("test3=good");
    });
    it("false bool argument", () => {
      const set = vi.spyOn(document, "cookie", "set");
      cookieStorage.setItem("test3", "good", {
        httpOnly: false,
        secure: false,
      });
      expect(set).toHaveBeenCalledWith("test3=good");
    });
  });

  it("(de)-serializes utf-8 characters correctly", () => {
    const set = vi.spyOn(document, "cookie", "set");
    const umlaute = "äöüÄÖÜ";
    cookieStorage.setItem("test4", umlaute);
    expect(set).toHaveBeenCalledWith("test4=" + encodeURIComponent(umlaute));
    expect(cookieStorage.getItem("test4")).toBe(umlaute);
  });

  it("(de)-serializes characters outside the basic multilingual plane", () => {
    cookieStorage.setItem("test5", "hi 👋");
    expect(cookieStorage.getItem("test5")).toBe("hi 👋");
  });

  it("(de)-serializes percent signs", () => {
    for (const value of ["100%", "50% off", "%zz", "5%fee", "20%card", "15%added", "30%before"]) {
      cookieStorage.setItem("test6", value);
      expect(cookieStorage.getItem("test6")).toBe(value);
    }
  });

  it("does not encode an already encoded value again", () => {
    const set = vi.spyOn(document, "cookie", "set");
    cookieStorage.setItem("test7", encodeURIComponent('{"a":1}'));
    expect(set).toHaveBeenCalledWith("test7=%7B%22a%22%3A1%7D");
  });

  it("matches special characters in the key literally", () => {
    cookieStorage.setItem("test-8", "other");
    expect(cookieStorage.getItem("test.8")).toBe(null);
    cookieStorage.setItem("test.8", "1");
    expect(cookieStorage.getItem("test.8")).toBe("1");
    cookieStorage.setItem("$test9", "2");
    expect(cookieStorage.getItem("$test9")).toBe("2");
  });
});
