import { describe, it, expect } from "vitest";
import { expectPrimitiveHydrates } from "../../../scripts/test-utils/hydration-harness.ts";

// Key and keyArray render JSX per item, so the server must build the same owner tree as the
// client (a root per item, created inside the list's memo); otherwise each row and every element
// after the list miss their server-rendered twins (#1181).
const imports = `import { createMemo, createSignal } from "solid-js";
import { Entries, Key, keyArray, MapEntries, Rerun, SetValues } from "@solid-primitives/keyed";`;

const items = `const items = [{ id: "a", v: "A" }, { id: "b", v: "B" }];`;
const mark = `ref={el => { el.dataset.hydrated = "yes"; }}`;

// Every row must be the server-rendered element, with its ref run during hydration.
const rowsHydrated = (count: number) => (container: HTMLElement) => {
  const rows = container.querySelectorAll<HTMLElement>("li");
  expect(rows.length).toBe(count);
  for (const row of rows) expect(row.dataset.hydrated).toBe("yes");
};

const cases: [string, string, string, number][] = [
  [
    "Key with a string `by`",
    items,
    `<ul><Key each={items} by="id">{item => <li ${mark}>{item().v}</li>}</Key></ul>`,
    2,
  ],
  [
    "Key with a function `by` and an index",
    items,
    `<ul><Key each={items} by={i => i.id}>{(item, i) => <li ${mark}>{i()}:{item().v}</li>}</Key></ul>`,
    2,
  ],
  [
    "Key with an empty list and a fallback",
    `const items: { id: string }[] = [];`,
    `<ul><Key each={items} by="id" fallback={<li ${mark}>empty</li>}>{item => <li>{item().id}</li>}</Key></ul>`,
    1,
  ],
  [
    "keyArray in a memo",
    `${items}
  const rows = createMemo(keyArray(() => items, i => i.id, item => <li ${mark}>{item().v}</li>));`,
    `<ul>{rows()}</ul>`,
    2,
  ],
  [
    "Entries",
    `const obj = { a: 1, b: 2 };`,
    `<ul><Entries of={obj}>{(k, v) => <li ${mark}>{k}:{v()}</li>}</Entries></ul>`,
    2,
  ],
  [
    "MapEntries",
    `const map = new Map([["a", 1], ["b", 2]]);`,
    `<ul><MapEntries of={map}>{(k, v) => <li ${mark}>{k}:{v()}</li>}</MapEntries></ul>`,
    2,
  ],
  [
    "SetValues",
    `const set = new Set(["a", "b"]);`,
    `<ul><SetValues of={set}>{v => <li ${mark}>{v}</li>}</SetValues></ul>`,
    2,
  ],
  [
    "Rerun",
    `const [n] = createSignal(1);`,
    `<ul><Rerun on={n}>{() => <li ${mark}>{n()}</li>}</Rerun></ul>`,
    1,
  ],
];

describe("keyed hydration", () => {
  it.each(cases)("%s hydrates its rows and later siblings", (_, setup, body, count) =>
    expectPrimitiveHydrates(
      { imports, setup, body, inspect: rowsHydrated(count) },
      import.meta.dirname,
    ),
  );
});
