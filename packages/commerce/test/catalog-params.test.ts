import { describe, expect, it } from "vitest";
import {
  catalogQueryFromSearchParams,
  catalogQueryKey,
  catalogQueryToSearchParams,
  decodeOffsetCursor,
  encodeOffsetCursor,
  normalizeCatalogQuery,
  toggleFilterToken,
  withCursor,
  withPrice,
  withSort,
  withTerm,
} from "../src/catalog/params.ts";
import type { CatalogQuery } from "../src/types.ts";

const sp = (s: string) => new URLSearchParams(s);

describe("catalogQueryFromSearchParams", () => {
  it("parses default keys", () => {
    expect(
      catalogQueryFromSearchParams(
        sp("q=shoes&filter=b&filter=a&sort=price-asc&after=abc&price_min=10&price_max=99.5"),
      ),
    ).toEqual({
      term: "shoes",
      filters: ["a", "b"],
      sort: "price-asc",
      cursor: "abc",
      price: { min: "10", max: "99.5" },
    });
  });

  it("returns an empty query for empty params", () => {
    expect(catalogQueryFromSearchParams(sp(""))).toEqual({});
  });

  it("drops empty values and omits undefined keys", () => {
    const q = catalogQueryFromSearchParams(
      sp("q=&filter=&filter=x&sort=&after=&price_min=&price_max="),
    );
    expect(q).toEqual({ filters: ["x"] });
    expect(Object.keys(q)).toEqual(["filters"]);
  });

  it("trims blank terms away", () => {
    expect(catalogQueryFromSearchParams(sp("q=%20%20"))).toEqual({});
    expect(catalogQueryFromSearchParams(sp("q=%20red%20shoe%20"))).toEqual({ term: "red shoe" });
  });

  it("dedupes and sorts repeated filters", () => {
    expect(
      catalogQueryFromSearchParams(sp("filter=c&filter=a&filter=c&filter=b&filter=a")).filters,
    ).toEqual(["a", "b", "c"]);
  });

  it("keeps opaque filter tokens verbatim (incl. JSON-ish and reserved chars)", () => {
    const tok = '{"productMetafield":{"key":"x","value":"a&b=c"}}';
    const params = new URLSearchParams();
    params.append("filter", tok);
    params.append("filter", " spaced ");
    expect(catalogQueryFromSearchParams(params).filters).toEqual([" spaced ", tok]);
  });

  it("drops non-decimal prices", () => {
    expect(catalogQueryFromSearchParams(sp("price_min=abc&price_max=-5"))).toEqual({});
    expect(catalogQueryFromSearchParams(sp("price_min=1e3&price_max=20"))).toEqual({
      price: { max: "20" },
    });
  });

  it("applies pageSize as first, ignoring invalid values", () => {
    expect(catalogQueryFromSearchParams(sp("q=a"), { pageSize: 24 })).toEqual({
      term: "a",
      first: 24,
    });
    expect(catalogQueryFromSearchParams(sp("q=a"), { pageSize: 0 })).toEqual({ term: "a" });
    expect(catalogQueryFromSearchParams(sp("q=a"), { pageSize: 2.5 })).toEqual({ term: "a" });
  });

  it("ignores collection by default but reads it when a key is configured", () => {
    expect(catalogQueryFromSearchParams(sp("collection=shirts"))).toEqual({});
    expect(catalogQueryFromSearchParams(sp("c=shirts"), { keys: { collection: "c" } })).toEqual({
      collection: "shirts",
    });
  });

  it("supports custom keys merged over defaults", () => {
    const keys = { term: "search", filter: "f", cursor: "page" };
    expect(
      catalogQueryFromSearchParams(sp("search=x&f=1&page=o:24&sort=new&q=ignored"), { keys }),
    ).toEqual({ term: "x", filters: ["1"], cursor: "o:24", sort: "new" });
  });

  it("uses the first value for non-repeated keys", () => {
    expect(catalogQueryFromSearchParams(sp("q=one&q=two&sort=a&sort=b"))).toEqual({
      term: "one",
      sort: "a",
    });
  });

  it("decodes unicode and plus-encoded terms", () => {
    expect(catalogQueryFromSearchParams(sp("q=caf%C3%A9+cr%C3%A8me")).term).toBe("café crème");
    expect(catalogQueryFromSearchParams(sp("q=%E9%9D%B4%F0%9F%91%9F")).term).toBe("靴👟");
  });

  it("NFC-normalises terms so composed/decomposed forms match", () => {
    const decomposed = catalogQueryFromSearchParams(sp("q=cafe%CC%81"));
    const composed = catalogQueryFromSearchParams(sp("q=caf%C3%A9"));
    expect(decomposed).toEqual(composed);
    expect(catalogQueryKey(decomposed)).toBe(catalogQueryKey(composed));
  });
});

describe("catalogQueryToSearchParams", () => {
  it("serialises in canonical order", () => {
    const out = catalogQueryToSearchParams({
      cursor: "abc",
      sort: "price-asc",
      price: { max: "50", min: "5" },
      filters: ["z", "a", "z"],
      term: "shoes",
    });
    expect(out.toString()).toBe(
      "q=shoes&filter=a&filter=z&price_min=5&price_max=50&sort=price-asc&after=abc",
    );
  });

  it("drops empty values and does not serialise first", () => {
    expect(
      catalogQueryToSearchParams({
        term: " ",
        filters: [""],
        sort: "",
        cursor: "",
        first: 24,
      }).toString(),
    ).toBe("");
  });

  it("does not write collection unless a key is configured", () => {
    expect(catalogQueryToSearchParams({ collection: "shirts" }).toString()).toBe("");
    expect(
      catalogQueryToSearchParams(
        { collection: "shirts" },
        { keys: { collection: "c" } },
      ).toString(),
    ).toBe("c=shirts");
  });

  it("preserves unrelated base params and replaces managed ones", () => {
    const base = sp("utm_source=mail&q=old&filter=old&after=xyz&Color=Red&sort=old");
    const out = catalogQueryToSearchParams({ term: "new", filters: ["n"] }, { base });
    expect(out.toString()).toBe("utm_source=mail&Color=Red&q=new&filter=n");
    // base is not mutated
    expect(base.get("q")).toBe("old");
  });

  it("clears managed keys from base when the query is empty", () => {
    const out = catalogQueryToSearchParams({}, { base: sp("q=x&price_min=1&keep=1") });
    expect(out.toString()).toBe("keep=1");
  });

  it("uses custom keys and leaves default-named params alone", () => {
    const out = catalogQueryToSearchParams(
      { term: "x", cursor: "o:24" },
      { keys: { term: "search", cursor: "page" }, base: sp("q=unrelated") },
    );
    expect(out.toString()).toBe("q=unrelated&search=x&page=o%3A24");
  });

  it("percent-encodes unicode", () => {
    const out = catalogQueryToSearchParams({ term: "靴 café" });
    expect(out.toString()).toBe("q=%E9%9D%B4+caf%C3%A9");
  });
});

describe("round trip", () => {
  const cases: CatalogQuery[] = [
    {},
    { term: "shoes" },
    { term: "靴👟 café & co = 100%" },
    { filters: ["a", "b", '{"k":"v&x=y"}'] },
    { price: { min: "0" } },
    { price: { max: "12.99" } },
    { price: { min: "1", max: "2" }, sort: "price-desc", cursor: "eyJvZmZzZXQiOjI0fQ==" },
    { term: "x", filters: ["tag:sale"], sort: "relevance", cursor: "o:48" },
  ];
  for (const q of cases) {
    it(`query -> params -> query: ${JSON.stringify(q)}`, () => {
      const back = catalogQueryFromSearchParams(catalogQueryToSearchParams(q));
      expect(back).toEqual(normalizeCatalogQuery(q));
      expect(catalogQueryKey(back)).toBe(catalogQueryKey(q));
    });
  }

  it("params -> query -> params is canonical (idempotent)", () => {
    const raw = sp("after=c&filter=b&q=%20hi%20&filter=a&filter=b&price_max=3&sort=s");
    const once = catalogQueryToSearchParams(catalogQueryFromSearchParams(raw));
    const twice = catalogQueryToSearchParams(catalogQueryFromSearchParams(once));
    expect(once.toString()).toBe("q=hi&filter=a&filter=b&price_max=3&sort=s&after=c");
    expect(twice.toString()).toBe(once.toString());
  });

  it("round trips collection with a configured key", () => {
    const keys = { collection: "cat" };
    const q = { collection: "shirts", term: "blue" };
    expect(catalogQueryFromSearchParams(catalogQueryToSearchParams(q, { keys }), { keys })).toEqual(
      q,
    );
  });
});

describe("catalogQueryKey", () => {
  it("is stable across filter order, duplicates, property order and empties", () => {
    const a = catalogQueryKey({ term: "x", filters: ["b", "a"], sort: "s" });
    const b = catalogQueryKey({ sort: "s", filters: ["a", "b", "a", ""], term: " x ", cursor: "" });
    expect(a).toBe(b);
  });

  it("distinguishes every field", () => {
    const base: CatalogQuery = {
      collection: "c",
      term: "t",
      filters: ["f"],
      price: { min: "1", max: "2" },
      sort: "s",
      first: 10,
      cursor: "k",
    };
    const variants: CatalogQuery[] = [
      { ...base, collection: "c2" },
      { ...base, term: "t2" },
      { ...base, filters: ["f", "g"] },
      { ...base, price: { min: "1" } },
      { ...base, price: { max: "2" } },
      { ...base, sort: "s2" },
      { ...base, first: 20 },
      { ...base, cursor: "k2" },
    ];
    const keys = new Set([base, ...variants].map(catalogQueryKey));
    expect(keys.size).toBe(variants.length + 1);
  });

  it("doesn't confuse price min and max", () => {
    expect(catalogQueryKey({ price: { min: "5" } })).not.toBe(
      catalogQueryKey({ price: { max: "5" } }),
    );
  });

  it("returns a JSON string", () => {
    expect(() => JSON.parse(catalogQueryKey({ term: "x" }))).not.toThrow();
  });
});

describe("query helpers", () => {
  const start: CatalogQuery = {
    collection: "shirts",
    term: "blue",
    filters: ["a", "c"],
    sort: "new",
    price: { min: "1" },
    first: 24,
    cursor: "next-page",
  };
  const frozen = Object.freeze({
    ...start,
    filters: Object.freeze([...start.filters!]),
  }) as CatalogQuery;

  it("toggleFilterToken adds, keeps sorted, and resets cursor", () => {
    const q = toggleFilterToken(frozen, "b");
    expect(q.filters).toEqual(["a", "b", "c"]);
    expect(q.cursor).toBeUndefined();
    expect("cursor" in q).toBe(false);
    expect(q).toMatchObject({ collection: "shirts", term: "blue", sort: "new", first: 24 });
  });

  it("toggleFilterToken removes an existing token and omits empty filters", () => {
    expect(toggleFilterToken(frozen, "a").filters).toEqual(["c"]);
    const q = toggleFilterToken({ filters: ["x"], cursor: "k" }, "x");
    expect(q).toEqual({});
  });

  it("toggleFilterToken works when filters is undefined", () => {
    expect(toggleFilterToken({}, "x")).toEqual({ filters: ["x"] });
  });

  it("helpers return new objects and do not mutate input", () => {
    for (const q of [
      toggleFilterToken(frozen, "z"),
      withSort(frozen, "old"),
      withTerm(frozen, "red"),
      withPrice(frozen, { max: "9" }),
      withCursor(frozen, "other"),
    ]) {
      expect(q).not.toBe(frozen);
    }
    expect(frozen).toEqual(start);
  });

  it("withSort sets/clears sort and resets cursor", () => {
    expect(withSort(frozen, "old")).toMatchObject({ sort: "old" });
    expect(withSort(frozen, "old").cursor).toBeUndefined();
    expect("sort" in withSort(frozen, undefined)).toBe(false);
  });

  it("withTerm sets/clears term and resets cursor", () => {
    expect(withTerm(frozen, " red ").term).toBe("red");
    expect(withTerm(frozen, "red").cursor).toBeUndefined();
    expect("term" in withTerm(frozen, "   ")).toBe(false);
    expect("term" in withTerm(frozen, undefined)).toBe(false);
  });

  it("withPrice sets/clears price and resets cursor", () => {
    expect(withPrice(frozen, { min: "5", max: "10" }).price).toEqual({ min: "5", max: "10" });
    expect(withPrice(frozen, { max: "10" }).price).toEqual({ max: "10" });
    expect("price" in withPrice(frozen, undefined)).toBe(false);
    expect("price" in withPrice(frozen, { min: "" })).toBe(false);
    expect(withPrice(frozen, { min: "5" }).cursor).toBeUndefined();
  });

  it("resets cursor even when the value is unchanged", () => {
    expect(withSort(frozen, "new").cursor).toBeUndefined();
  });

  it("withCursor only changes the cursor", () => {
    const q = withCursor(frozen, "o:48");
    expect(q).toEqual({ ...start, cursor: "o:48" });
    expect("cursor" in withCursor(frozen, undefined)).toBe(false);
  });

  it("helper output survives a URL round trip unchanged", () => {
    const q = withTerm(toggleFilterToken({}, "tag:x"), "靴");
    const { first: _first, collection: _c, ...urlPart } = q;
    expect(catalogQueryFromSearchParams(catalogQueryToSearchParams(q))).toEqual(urlPart);
  });
});

describe("offset cursor codec", () => {
  it("encodes non-negative integers", () => {
    expect(encodeOffsetCursor(0)).toBe("o:0");
    expect(encodeOffsetCursor(48)).toBe("o:48");
  });

  it("rejects invalid offsets", () => {
    expect(() => encodeOffsetCursor(-1)).toThrow(RangeError);
    expect(() => encodeOffsetCursor(1.5)).toThrow(RangeError);
    expect(() => encodeOffsetCursor(NaN)).toThrow(RangeError);
    expect(() => encodeOffsetCursor(Infinity)).toThrow(RangeError);
  });

  it("decodes valid cursors", () => {
    expect(decodeOffsetCursor("o:0")).toBe(0);
    expect(decodeOffsetCursor("o:48")).toBe(48);
    expect(decodeOffsetCursor(encodeOffsetCursor(10_000))).toBe(10_000);
  });

  it("returns undefined for non-offset cursors", () => {
    for (const c of [
      undefined,
      null,
      "",
      "o:",
      "o:-1",
      "o:1.5",
      "o:01",
      "o:abc",
      "O:4",
      " o:4",
      "o:4 ",
      "eyJvZmZzZXQiOjB9",
      "o:99999999999999999999",
    ]) {
      expect(decodeOffsetCursor(c)).toBeUndefined();
    }
  });
});
