import { expect, describe, it } from "vitest";
import { createMemo, createRoot, createSignal, flush, onCleanup } from "solid-js";
import { indexRange } from "../src/index.js";

describe("indexRange", () => {
  it("returns a correct array", () =>
    createRoot(dispose => {
      expect(
        indexRange(
          () => -3.5,
          () => 0.2,
          () => 1.5,
          n => n(),
        )(),
      ).toEqual([-3.5, -2, -0.5]);

      const a = indexRange(
        () => 0,
        () => 2,
        () => 0.2,
        n => n(),
      )();
      for (let n = 0, i = 0; i < 10; n += 0.2, i++) {
        expect(a[i]).toBe(n);
      }

      expect(
        indexRange(
          () => 5,
          () => -5,
          () => 2,
          n => n(),
        )(),
      ).toEqual([5, 3, 1, -1, -3]);

      expect(
        indexRange(
          () => 0,
          () => 0.5,
          () => 1,
          n => n(),
        )(),
      ).toEqual([0]);

      expect(
        indexRange(
          () => 0.5,
          () => 0,
          () => 1,
          n => n(),
        )(),
      ).toEqual([0.5]);

      dispose();
    }));

  it("does not add an item past the end of a fractional range", () =>
    createRoot(dispose => {
      const mapped = indexRange(
        () => 0.1,
        () => 0.4,
        () => 0.1,
        n => n(),
      )();
      expect(mapped).toHaveLength(3);
      dispose();
    }));

  it("updates to correct array", () => {
    const [start, setStart] = createSignal(-3.5);
    const [to, setTo] = createSignal(0.2);
    const [step, setStep] = createSignal(1.5);

    const [dispose, mapped] = createRoot(
      dispose => [dispose, indexRange(start, to, step, n => n)] as const,
    );

    const a = mapped();
    expect(a.length).toBe(3);
    expect(a[0]?.()).toBe(-3.5);
    expect(a[1]?.()).toBe(-2);
    expect(a[2]?.()).toBe(-0.5);

    setStart(0);
    setTo(2);
    setStep(0.2);
    flush();
    const b = mapped();
    flush(); // apply batched setter writes for existing items
    for (let n = 0, i = 0; i < 10; n += 0.2, i++) {
      expect(b[i]?.()).toBe(n);
    }

    setStart(5);
    setTo(-5);
    setStep(2);
    flush();
    const c = mapped();
    flush(); // apply batched setter writes for existing items
    expect(c.length).toBe(5);
    expect(c[0]?.()).toBe(5);
    expect(c[1]?.()).toBe(3);
    expect(c[2]?.()).toBe(1);
    expect(c[3]?.()).toBe(-1);
    expect(c[4]?.()).toBe(-3);

    dispose();
  });

  it("maps only added indexes", () => {
    const [start, setStart] = createSignal(4);
    const [to, setTo] = createSignal(8);
    const [step] = createSignal(1);
    const captured: (string | number)[] = [];

    const [dispose, mapped] = createRoot(
      dispose =>
        [
          dispose,
          indexRange(start, to, step, n => {
            captured.push(n());
          }),
        ] as const,
    );

    mapped();
    expect(captured).toEqual([4, 5, 6, 7]);

    setStart(6);
    setTo(9);
    flush();
    mapped();
    expect(captured).toEqual([4, 5, 6, 7]);

    setStart(4);
    setTo(10);
    flush();
    mapped();
    expect(captured).toEqual([4, 5, 6, 7, 7, 8, 9]);

    dispose();
  });

  it("disposes on remove and cleanup", () => {
    const [start, setStart] = createSignal(4);
    const [to, setTo] = createSignal(8);
    const [step, setStep] = createSignal(1);
    const captured: (string | number)[] = [];

    const [dispose, mapped] = createRoot(
      dispose =>
        [
          dispose,
          indexRange(start, to, step, n => {
            onCleanup(() => captured.push(n()));
          }),
        ] as const,
    );

    mapped();
    expect(captured).toEqual([]);

    setStart(6);
    setTo(9);
    flush();
    mapped();
    expect(captured).toEqual([7]);

    setStart(6);
    setTo(9);
    flush();
    mapped();
    expect(captured).toEqual([7]);

    setStep(1.5);
    flush();
    mapped();
    expect(captured).toEqual([7, 8]);

    dispose();
  });

  it("displays a fallback", () => {
    const [start, setStart] = createSignal(4);
    const [to, setTo] = createSignal(8);
    const [step] = createSignal(1);

    const [dispose, mapped] = createRoot(
      dispose =>
        [
          dispose,
          indexRange<string | number>(start, to, step, n => n(), { fallback: () => "fb" }),
        ] as const,
    );

    setStart(0);
    setTo(0);
    flush();
    expect(mapped()).toEqual(["fb"]);

    setTo(2);
    flush();
    expect(mapped()).toEqual([0, 1]);

    dispose();
  });

  it("updates a memo when the number of items changes", () => {
    const [to, setTo] = createSignal(3);
    const [text, dispose] = createRoot(dispose => {
      const mapped = createMemo(
        indexRange(
          () => 0,
          to,
          () => 1,
          n => n(),
        ),
      );
      return [createMemo(() => mapped().join()), dispose] as const;
    });
    const read = (n: number) => (setTo(n), flush(), text());

    expect(text()).toBe("0,1,2");
    expect(read(5)).toBe("0,1,2,3,4");
    expect(read(2)).toBe("0,1");
    expect(read(0)).toBe("");
    expect(read(4)).toBe("0,1,2,3");

    dispose();
  });

  it("returns the same array when only the values change", () => {
    const [start, setStart] = createSignal(0);
    const [mapped, dispose] = createRoot(dispose => [
      createMemo(
        indexRange(
          start,
          () => start() + 3,
          () => 1,
          n => n,
        ),
      ),
      dispose,
    ]);
    const before = mapped();

    setStart(5);
    flush();
    expect(mapped()).toBe(before);
    expect(mapped().map(n => n())).toEqual([5, 6, 7]);

    dispose();
  });
});
