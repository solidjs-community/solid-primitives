import { describe, expect, test } from "vitest";
import * as i18n from "../src/index.js";
import { createEffect, createMemo, createRoot, createSignal, flush } from "solid-js";
import { enDict, plDict } from "./setup.js";
import type { Locale } from "./setup.js";

describe("dict", () => {
  test("flatten", () => {
    const flat = i18n.flatten(enDict);

    expect(flat).toEqual({
      ...enDict,
      "numbers.1": "one",
      "numbers.2": "two",
      "numbers.3": "three",
      "data.class": enDict.data.class,
      "data.currency": enDict.data.currency,
      "data.currency.name": "dollar",
      "data.currency.symbol": "$",
      "data.currency.iso": "USD",
      "data.currency.to.usd": 1,
      "data.users": enDict.data.users,
      "data.users.0": enDict.data.users[0],
      "data.users.0.name": "John",
      "data.users.1": enDict.data.users[1],
      "data.users.1.name": "Kate",
      "data.formatList": enDict.data.formatList,
    } satisfies typeof flat);
  });

  test("prefix", () => {
    const dict = {
      "data.a": 123,
      "data.b": { foo: "bar" },
      c: "d",
    };
    const prefixed = i18n.prefix(dict, "prefix");

    expect(prefixed).toEqual({
      "prefix.data.a": 123,
      "prefix.data.b": { foo: "bar" },
      "prefix.c": "d",
    });
  });
});

describe("template", () => {
  test("identity template resolver", () => {
    expect(i18n.identityResolveTemplate("hello!")).toBe("hello!");

    expect(i18n.identityResolveTemplate("hello {{name}}!", { name: "Tester" })).toBe(
      "hello {{name}}!",
    );
  });

  test("default template resolver", () => {
    expect(i18n.resolveTemplate("hello!")).toBe("hello!");

    expect(i18n.resolveTemplate("hello {{name}}!", { name: "Tester" })).toBe("hello Tester!");

    expect(i18n.resolveTemplate("hello {{ name }}!", { name: "Tester" })).toBe("hello Tester!");

    expect(
      i18n.resolveTemplate("hello {{name}} and {{extra}}!", { name: "Tester", extra: "John" }),
    ).toBe("hello Tester and John!");

    expect(
      i18n.resolveTemplate("hello {{ name }} and {{ extra }}!", { name: "Tester", extra: "John" }),
    ).toBe("hello Tester and John!");

    expect(i18n.resolveTemplate("hello {{name}} and {{extra}}!")).toBe(
      "hello {{name}} and {{extra}}!",
    );
  });

  test("preserves literal $ patterns and placeholders in values", () => {
    expect(i18n.resolveTemplate("Total: {{ price }}", { price: "$$100" })).toBe("Total: $$100");
    expect(i18n.resolveTemplate("Value: {{ v }}", { v: "$&" })).toBe("Value: $&");
    expect(i18n.resolveTemplate("Hello {{ name }}!", { name: "$'world" })).toBe("Hello $'world!");
    expect(i18n.resolveTemplate("Hello {{ name }}!", { name: "$`world" })).toBe("Hello $`world!");
    expect(
      i18n.resolveTemplate("{{ greeting }}, {{ name }}!", { greeting: "{{ name }}", name: "John" }),
    ).toBe("{{ name }}, John!");
  });

  test("treats placeholder keys literally and ignores inherited properties", () => {
    expect(i18n.resolveTemplate("{{ a.b }} {{ aXb }}", { "a.b": "X" })).toBe("X {{ aXb }}");
    expect(i18n.resolveTemplate("{{ [a }}", { "[a": "X" })).toBe("X");
    expect(i18n.resolveTemplate("{{ toString }}", {})).toBe("{{ toString }}");
  });

  test("calls accessor values and stays reactive", () => {
    const [name, setName] = createSignal("John");
    const [message, dispose] = createRoot(dispose => [
      createMemo(() => i18n.resolveTemplate("hello {{ name }}!", { name })),
      dispose,
    ]);
    flush();
    expect(message()).toBe("hello John!");

    setName("$&");
    flush();
    expect(message()).toBe("hello $&!");
    dispose();
  });
});

describe("translator", () => {
  let flatDict = i18n.flatten(enDict);

  const t = i18n.translator(() => flatDict, i18n.resolveTemplate);

  test("initial", () => {
    expect(t("hello", { name: "Tester", thing: "day" })).toBe("Hello Tester! How is your day?");
    expect(t("numbers.1")).toBe("one");
    expect(t("data.class")).toBe(enDict.data.class);
    expect(t("data.currency.name")).toBe("dollar");
    expect(t("data.currency.to.usd")).toBe(1);
    expect(t("data.users")).toEqual(enDict.data.users);
    expect(t("data.formatList", ["John", "Kate", "Tester"])).toBe("John, Kate and Tester");
    expect(t("jsx", "Tester")).toEqual(enDict.jsx("Tester"));
  });

  test("after change", () => {
    flatDict = i18n.flatten(plDict);

    expect(t("hello", { name: "Tester", thing: "dzień" })).toBe("Cześć Tester!");
    expect(t("numbers.1")).toBe("jeden");
    expect(t("data.class")).toBe(plDict.data.class);
    expect(t("data.currency.name")).toBe("złoty");
    expect(t("data.currency.to.usd")).toBe(0.27);
    expect(t("data.users")).toEqual(plDict.data.users);
    expect(t("data.formatList", ["John", "Kate", "Tester"])).toBe("John, Kate i Tester");
    expect(t("jsx", "Tester")).toEqual(plDict.jsx("Tester"));
  });

  test("missing key returns undefined by default", () => {
    const dict = i18n.flatten(enDict) as any;
    const missingT = i18n.translator(() => dict, i18n.resolveTemplate);
    expect(missingT("does.not.exist" as any)).toBeUndefined();
  });

  test("missing key defers to onMissingKey when the dict is loaded", () => {
    const dict = i18n.flatten(enDict) as any;
    const missingT = i18n.translator(() => dict, i18n.resolveTemplate, i18n.missingKeyAsPath);
    expect(missingT("does.not.exist" as any)).toBe("does.not.exist");
  });

  test("onMissingKey is not called while the dict itself is unavailable", () => {
    const onMissingKey = (path: string) => `missing:${path}`;
    const missingT = i18n.translator(() => undefined, i18n.resolveTemplate, onMissingKey);
    expect(missingT("hello" as any)).toBeUndefined();
  });

  test("onMissingKey does not fire for present falsy values", () => {
    const dict = { zero: 0, empty: "", isFalse: false, isNull: null } as any;
    const calls: string[] = [];
    const t2 = i18n.translator(
      () => dict,
      i18n.resolveTemplate,
      path => {
        calls.push(path);
        return "missing";
      },
    );
    expect(t2("zero" as any)).toBe(0);
    expect(t2("empty" as any)).toBe("");
    expect(t2("isFalse" as any)).toBe(false);
    expect(t2("isNull" as any)).toBe(null);
    expect(calls).toEqual([]);
  });
});

describe("source text as key", () => {
  const deDict = {
    "Hello {{ name }}!": "Hallo {{ name }}!",
    "Goodbye!": "Auf Wiedersehen!",
  };

  test("onMissingKey receives the translator arguments", () => {
    const calls: unknown[][] = [];
    const t = i18n.translator(
      () => ({}) as Record<string, string>,
      i18n.resolveTemplate,
      (...args) => {
        calls.push(args);
        return undefined;
      },
    );
    t("missing {{ x }}", { x: 1 });
    t("missing");
    expect(calls).toEqual([["missing {{ x }}", { x: 1 }], ["missing"]]);
  });

  test("missingKeyAsTemplate falls back to the resolved key", () => {
    const [locale, setLocale] = createSignal<"en" | "de">("en");
    const dict = (): Record<string, string> => (locale() === "de" ? deDict : {});
    const t = i18n.translator(
      dict,
      i18n.resolveTemplate,
      i18n.missingKeyAsTemplate(i18n.resolveTemplate),
    );

    expect(t("Hello {{ name }}!", { name: "John" })).toBe("Hello John!");
    expect(t("Goodbye!")).toBe("Goodbye!");
    expect(t("Untranslated {{ n }}", { n: 3 })).toBe("Untranslated 3");

    setLocale("de");
    flush();
    expect(t("Hello {{ name }}!", { name: "John" })).toBe("Hallo John!");
    expect(t("Goodbye!")).toBe("Auf Wiedersehen!");
    expect(t("Untranslated {{ n }}", { n: 3 })).toBe("Untranslated 3");
  });

  test("missingKeyAsTemplate still resolves to undefined while the dict is unavailable", () => {
    const t = i18n.translator(
      () => undefined as Record<string, string> | undefined,
      i18n.resolveTemplate,
      i18n.missingKeyAsTemplate(i18n.resolveTemplate),
    );
    expect(t("Hello {{ name }}!", { name: "John" })).toBeUndefined();
  });

  test("existing single-argument handlers keep working", () => {
    const handler = (path: string): string => `?${path}`;
    const t = i18n.translator(() => ({}) as Record<string, string>, i18n.resolveTemplate, handler);
    expect(t("a {{ x }}", { x: 1 })).toBe("?a {{ x }}");
    const t2 = i18n.translator(
      () => ({}) as Record<string, string>,
      i18n.resolveTemplate,
      i18n.missingKeyAsPath,
    );
    expect(t2("a {{ x }}", { x: 1 })).toBe("a {{ x }}");
  });

  test("missingKeyAsTemplate works with resolveRichTemplate", () => {
    const t = i18n.translator(
      () => ({}) as Record<string, string>,
      i18n.resolveRichTemplate,
      i18n.missingKeyAsTemplate(i18n.resolveRichTemplate),
    );
    expect(t("Hi {{ name }}", { name: "John" })).toBe("Hi John");
    const node = { rich: true } as any;
    expect(t("Hi {{ name }}", { name: node })).toEqual(["Hi ", node, ""]);
  });

  test("inherited Object.prototype names are treated as missing keys", () => {
    const t = i18n.translator(
      () => ({}) as Record<string, string>,
      i18n.resolveTemplate,
      i18n.missingKeyAsTemplate(i18n.resolveTemplate),
    );
    for (const key of ["toString", "constructor", "hasOwnProperty", "valueOf", "__proto__"]) {
      expect(t(key)).toBe(key);
    }
    const flat = i18n.flatten({ a: { b: "nested" } });
    const t2 = i18n.translator(() => flat, i18n.resolveTemplate);
    expect(t2("a.b")).toBe("nested");
    expect(t2("a.toString" as any)).toBeUndefined();
    expect(t2("toString" as any)).toBeUndefined();
    // own keys that shadow prototype names still resolve
    const t3 = i18n.translator(() => ({ toString: "To string" }), i18n.resolveTemplate);
    expect(t3("toString")).toBe("To string");
    // a null dictionary (e.g. from untyped JS) must not throw, as with the previous `?.` lookup
    const t4 = i18n.translator(() => null as any, i18n.resolveTemplate);
    expect(t4("toString" as any)).toBeUndefined();
  });

  test("fallback updates reactively when the locale changes", () => {
    const [locale, setLocale] = createSignal<"en" | "de">("en");
    const t = i18n.translator(
      (): Record<string, string> => (locale() === "de" ? deDict : {}),
      i18n.resolveTemplate,
      i18n.missingKeyAsTemplate(i18n.resolveTemplate),
    );
    const results: string[] = [];
    const dispose = createRoot(dispose => {
      createEffect(
        () => t("Hello {{ name }}!", { name: "John" }),
        value => {
          results.push(value);
        },
      );
      return dispose;
    });
    flush();
    setLocale("de");
    flush();
    expect(results).toEqual(["Hello John!", "Hallo John!"]);
    dispose();
  });

  test("keys may start with a dot", () => {
    const dict: Record<string, string> = { ".NET developer": ".NET-Entwickler", "...": "…" };
    const t = i18n.translator(() => dict, i18n.resolveTemplate, i18n.missingKeyAsPath);

    expect(t(".NET developer")).toBe(".NET-Entwickler");
    expect(t("...")).toBe("…");
    expect(t(".gitignore")).toBe(".gitignore");
  });

  test("chained, proxied and unscoped paths don't start with a dot", () => {
    const dict = { hello: "hello", food: { meat: "meat" } };
    const paths: string[] = [];
    const t = ((path: string) => paths.push(path)) as any;

    i18n.chainedTranslator(dict, t).food.meat();
    i18n.proxyTranslator<typeof dict, string>(t).food.meat();
    (i18n.scopedTranslator as any)(t, "")("hello");
    expect(paths).toEqual(["food.meat", "food.meat", "hello"]);
  });

  test("chained and proxied paths keep an empty key", () => {
    const dict = { "": { hello: "nested" }, hello: "root" };
    const flatDict: Record<string, any> = i18n.flatten(dict);
    const t = i18n.translator(() => flatDict) as any;

    expect((i18n.chainedTranslator(dict, t) as any)[""].hello()).toBe("nested");
    expect((i18n.proxyTranslator(t) as any)[""].hello()).toBe("nested");
    expect((i18n.chainedTranslator(dict, t) as any).hello()).toBe("root");
    expect((i18n.proxyTranslator(t) as any).hello()).toBe("root");
  });
});

describe("scopedTranslator", () => {
  let flatDict = i18n.flatten(enDict);

  const _t = i18n.translator(() => flatDict, i18n.resolveTemplate);
  const t = i18n.scopedTranslator(_t, "data");

  test("initial", () => {
    expect(t("class")).toBe(enDict.data.class);
    expect(t("currency.name")).toBe("dollar");
    expect(t("currency.to.usd")).toBe(1);
    expect(t("users")).toEqual(enDict.data.users);
    expect(t("formatList", ["John", "Kate", "Tester"])).toBe("John, Kate and Tester");
  });

  test("after change", () => {
    flatDict = i18n.flatten(plDict);

    expect(t("class")).toBe(plDict.data.class);
    expect(t("currency.name")).toBe("złoty");
    expect(t("currency.to.usd")).toBe(0.27);
    expect(t("users")).toEqual(plDict.data.users);
    expect(t("formatList", ["John", "Kate", "Tester"])).toBe("John, Kate i Tester");
  });
});

Object.entries({
  chained: i18n.chainedTranslator,
  proxy: (_, t) => i18n.proxyTranslator(t),
} satisfies Record<string, typeof i18n.chainedTranslator>).forEach(([name, fn]) => {
  describe(name, () => {
    let flatDict = i18n.flatten(enDict);

    const t = i18n.translator(() => flatDict, i18n.resolveTemplate);

    const chained = fn(enDict, t);

    test("initial", () => {
      expect(chained.hello({ name: "Tester", thing: "day" })).toBe(
        "Hello Tester! How is your day?",
      );
      expect(chained.numbers[1]()).toBe("one");
      expect(chained.data.class()).toBe(enDict.data.class);
      expect(chained.data.currency.name()).toBe("dollar");
      expect(chained.data.currency["to.usd"]()).toBe(1);
      expect(chained.data.users()).toEqual(enDict.data.users);
      expect(chained.data.formatList(["John", "Kate", "Tester"])).toBe("John, Kate and Tester");
      expect(chained.jsx("Tester")).toEqual(enDict.jsx("Tester"));
    });

    test("after change", () => {
      flatDict = i18n.flatten(plDict);

      expect(chained.hello({ name: "Tester", thing: "dzień" })).toBe("Cześć Tester!");
      expect(chained.numbers[1]()).toBe("jeden");
      expect(chained.data.class()).toBe(plDict.data.class);
      expect(chained.data.currency.name()).toBe("złoty");
      expect(chained.data.currency["to.usd"]()).toBe(0.27);
      expect(chained.data.users()).toEqual(plDict.data.users);
      expect(chained.data.formatList(["John", "Kate", "Tester"])).toBe("John, Kate i Tester");
      expect(chained.jsx("Tester")).toEqual(plDict.jsx("Tester"));
    });
  });
});

describe("reactive", () => {
  test("with translator", () => {
    const [locale, setLocale] = createSignal<Locale>("en");
    let hello = "";
    let toUsd = 0;

    const dispose = createRoot(dispose => {
      const dict = createMemo(() => i18n.flatten(locale() === "en" ? enDict : plDict));

      const t = i18n.translator(dict, i18n.resolveTemplate);
      const chained = i18n.chainedTranslator(enDict, t);

      createEffect(
        () => ({
          hello: t("hello", { name: "Tester", thing: "day" }),
          toUsd: chained.data.currency["to.usd"](),
        }),
        ({ hello: h, toUsd: u }) => {
          hello = h;
          toUsd = u;
        },
      );

      return dispose;
    });

    flush();
    expect(hello).toBe("Hello Tester! How is your day?");
    expect(toUsd).toBe(1);

    setLocale("pl");
    flush();
    expect(hello).toBe("Cześć Tester!");
    expect(toUsd).toBe(0.27);

    dispose();
  });
});
