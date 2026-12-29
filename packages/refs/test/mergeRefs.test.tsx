import type { JSX } from "@solidjs/web";
import { createRoot, flush } from "solid-js";
import { describe, test, expect, expectTypeOf } from "vitest";
import { mergeRefs, Ref, Refs } from "../src/index.js";

describe("mergeRefs", () => {
  test("chains multiple ref callbacks", () => {
    let local: HTMLButtonElement | undefined;
    let forwarded: HTMLButtonElement | undefined;
    const el = document.createElement("button");

    const merged = mergeRefs<HTMLButtonElement>(
      e => (local = e),
      e => (forwarded = e),
    );
    merged(el);

    expect(local).instanceOf(HTMLButtonElement);
    expect(forwarded).instanceOf(HTMLButtonElement);
    expect(local).toBe(el);
    expect(forwarded).toBe(el);
  });

  test("ignores undefined refs", () => {
    const el = document.createElement("button");
    let called = false;
    const merged = mergeRefs<HTMLButtonElement>(undefined, _e => {
      called = true;
    });
    merged(el);
    expect(called).toBe(true);
  });

  test("chains nested Solid 2 array refs in order", () => {
    const el = document.createElement("button");
    const calls: [string, HTMLButtonElement][] = [];
    const propsRef: JSX.Ref<HTMLButtonElement> = [
      e => calls.push(["a", e]),
      undefined,
      [e => calls.push(["b", e]), [undefined, e => calls.push(["c", e])]],
      [],
    ];

    const merged = mergeRefs<HTMLButtonElement>(propsRef, e => calls.push(["d", e]));
    merged(el);

    expect(calls).toEqual([
      ["a", el],
      ["b", el],
      ["c", el],
      ["d", el],
    ]);
  });

  test("ignores raw element values alongside nested callbacks", () => {
    const el = document.createElement("button");
    const calls: [string, HTMLButtonElement][] = [];
    const merged = mergeRefs<HTMLButtonElement>(el, [
      el,
      undefined,
      [e => calls.push(["a", e])],
      e => calls.push(["b", e]),
    ]);
    merged(el);

    expect(calls).toEqual([
      ["a", el],
      ["b", el],
    ]);
  });

  test("infers element type from Solid 2 JSX.Ref", () => {
    const el = document.createElement("button");
    const calls: HTMLButtonElement[] = [];
    const forward = (propsRef: JSX.Ref<HTMLButtonElement>) =>
      mergeRefs(propsRef, e => calls.push(e));

    const merged = forward([e => calls.push(e)]);
    expectTypeOf(merged).toEqualTypeOf<(el: HTMLButtonElement) => void>();
    merged(el);

    expect(calls).toEqual([el, el]);
  });

  test("handles empty ref arrays", () => {
    const el = document.createElement("button");
    const calls: HTMLButtonElement[] = [];

    expect(() => mergeRefs<HTMLButtonElement>([])(el)).not.toThrow();

    mergeRefs<HTMLButtonElement>([], e => calls.push(e))(el);
    expect(calls).toEqual([el]);
  });
});

describe("Ref and Refs", () => {
  test("accepts nested array refs", () => {
    createRoot(dispose => {
      const singleCalls: [string, Element | undefined][] = [];
      const multiCalls: [string, Element[]][] = [];
      const singleRef: JSX.Ref<Element | undefined> = [
        el => singleCalls.push(["a", el]),
        [undefined, el => singleCalls.push(["b", el])],
      ];
      const multiRef: JSX.Ref<Element[]> = [
        els => multiCalls.push(["a", els]),
        [undefined, els => multiCalls.push(["b", els])],
      ];
      const child = (<div />) as HTMLDivElement;

      <Ref ref={singleRef}>{child}</Ref>;
      <Refs ref={multiRef}>{child}</Refs>;
      flush();

      expect(singleCalls).toEqual([
        ["a", child],
        ["b", child],
      ]);
      expect(multiCalls).toEqual([
        ["a", [child]],
        ["b", [child]],
      ]);

      singleCalls.length = 0;
      multiCalls.length = 0;
      dispose();
      expect(singleCalls).toEqual([
        ["a", undefined],
        ["b", undefined],
      ]);
      expect(multiCalls).toEqual([
        ["a", []],
        ["b", []],
      ]);
    });
  });
});
