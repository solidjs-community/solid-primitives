import { describe, test, expect } from "vitest";
import { createRoot, flush } from "solid-js";
import { createMarker, makeSearchRegex } from "../src/index.js";

describe("makeSearchRegex", () => {
  test("empty string", () => {
    expect(makeSearchRegex("").test("hello")).toBe(false);
    expect(makeSearchRegex("").test("")).toBe(false);
  });

  test("is case-insensitive", () => {
    expect(makeSearchRegex("Abc").test("hello ABC")).toBe(true);
    expect(makeSearchRegex("Abc").test("aabcc")).toBe(true);
    expect(makeSearchRegex("Abc").test("a b c")).toBe(false);
  });

  test("matches multiple words", () => {
    expect(makeSearchRegex("abc def").test("hello abc def")).toBe(true);
    expect(makeSearchRegex("abc def").test("hello abc")).toBe(true);
    expect(makeSearchRegex("abc def").test("hello def")).toBe(true);
    expect(makeSearchRegex("abc def").test("hello abc def ghi")).toBe(true);
    expect(makeSearchRegex("abc def").test("hello")).toBe(false);
  });

  test("ignores non-word characters", () => {
    expect(makeSearchRegex("a.bc").test("abc")).toBe(true);
    expect(makeSearchRegex("a.bc").test("a.bc")).toBe(false);
  });

  test.each([
    ["Müller", "Herr Müller", ["Müller"]],
    ["über uns", "Über uns", ["Über", "uns"]],
    ["cafe\u0301", "the cafe\u0301 is open", ["cafe\u0301"]], // e + combining accent
    ["привет", "Привет, мир", ["Привет"]],
    ["東京", "東京タワー", ["東京"]],
    ["안녕", "안녕하세요", ["안녕"]],
    ["हिन्दी", "यह हिन्दी है", ["हिन्दी"]], // vowel signs are marks
    ["می\u200cخواهم", "من می\u200cخواهم", ["می\u200cخواهم"]], // zero-width non-joiner
    ["(привет!)", "привет", ["привет"]],
    ["ന്\u200d", "അവന്\u200d", ["ന്\u200d"]], // zero-width joiner
    ["Straße", "STRAẞE", ["STRAẞE"]],
    ["𞤆𞤵𞤤𞤢𞤪", "𞤆𞤓𞤂𞤀𞤈", ["𞤆𞤓𞤂𞤀𞤈"]], // letters outside of the basic plane
    ["caf\u00e9", "the cafe\u0301", ["cafe\u0301"]], // the same text, composed and decomposed
    ["cafe\u0301", "the caf\u00e9", ["caf\u00e9"]],
    ["\uf900", "\uf900", ["\uf900"]], // a letter that normalize() replaces with another one
  ])("matches words in other languages: %s", (search, text, expected) => {
    expect(text.match(makeSearchRegex(search))).toEqual(expected);
  });

  test.each([
    ["a❤️", "a b", ["a"]],
    ["1️⃣ step", "step 1", ["step", "1"]],
    ["👩‍💻 dev", "👩‍👧 dev", ["dev"]],
    ["👍🏽 ok", "👍🏽 ok", ["ok"]],
    ["🇩🇪 Berlin", "🇩🇪 Berlin", ["Berlin"]],
    ["❤️", "a ❤️", null],
    ["👩‍💻", "a 👩‍💻", null],
  ])("ignores all parts of an emoji: %s", (search, text, expected) => {
    expect(text.match(makeSearchRegex(search))).toEqual(expected);
  });

  test("trims search", () => {
    expect(makeSearchRegex("   abc   ").test("abc")).toBe(true);
    expect(makeSearchRegex("   abc   ").test("hello abc")).toBe(true);
  });
});

describe("createMarker", () => {
  test("marking test", () =>
    createRoot(dispose => {
      const mark = createMarker(text => text);

      const result = mark("Hello world!", /\w+/g);

      expect(result).toEqual([expect.any(Function), " ", expect.any(Function), "!"]);

      expect((result[0] as Function)()).toBe("Hello");
      expect((result[2] as Function)()).toBe("world");

      dispose();
    }));

  test("empty regex", () => {
    createRoot(dispose => {
      const mark = createMarker(text => text);
      const result = mark("Hello world!", new RegExp(""));

      expect(result).toEqual(["Hello world!"]);

      dispose();
    });
  });

  test("empty string", () => {
    createRoot(dispose => {
      const mark = createMarker(text => text);
      const result = mark("", /\w+/g);

      expect(result).toEqual([""]);

      dispose();
    });
  });

  test("no matches", () => {
    createRoot(dispose => {
      const mark = createMarker(text => text);
      const result = mark("Hello world!", /a/g);

      expect(result).toEqual(["Hello world!"]);

      dispose();
    });
  });

  test("matching multiple times", () => {
    createRoot(dispose => {
      const mark = createMarker(text => text);
      const result1 = mark("Hello world!", /l/g);

      expect(result1).toEqual([
        "He",
        expect.any(Function),
        expect.any(Function),
        "o wor",
        expect.any(Function),
        "d!",
      ]);
      expect((result1[1] as Function)()).toBe("l");
      expect((result1[2] as Function)()).toBe("l");
      expect((result1[4] as Function)()).toBe("l");

      const result2 = mark("Hello world!", /\w+/g);

      expect(result2).toEqual([expect.any(Function), " ", expect.any(Function), "!"]);
      expect((result2[0] as Function)()).toBe("Hello");
      expect((result2[2] as Function)()).toBe("world");

      dispose();
    });
  });

  test("element caching", () => {
    createRoot(dispose => {
      let count = 0;
      const mark = createMarker(text => {
        count++;
        return text;
      });

      createRoot(dispose => {
        const result = mark("Hello world!", /\w+/g);
        expect(result).toEqual([expect.any(Function), " ", expect.any(Function), "!"]);
        expect((result[0] as Function)()).toBe("Hello");
        expect((result[2] as Function)()).toBe("world");
        dispose();
      });
      createRoot(dispose => {
        const result = mark("Hello solid!", /\w+/g);
        // Reused signals have deferred writes in Solid 2.0 — flush before reading.
        flush();
        expect(result).toEqual([expect.any(Function), " ", expect.any(Function), "!"]);
        expect((result[0] as Function)()).toBe("Hello");
        expect((result[2] as Function)()).toBe("solid");
        dispose();
      });

      expect(count).toBe(2);

      dispose();
    });
  });
});
