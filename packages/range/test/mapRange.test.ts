import { expect, describe, it } from "vitest";
import { createMemo, createRoot, createSignal, flush, onCleanup } from "solid-js";
import { mapRange } from "../src/index.js";

describe("mapRange", () => {
  it("returns a correct array", () =>
    createRoot(dispose => {
      expect(
        mapRange(
          () => -3.5,
          () => 0.2,
          () => 1.5,
          n => n,
        )(),
      ).toEqual([-3.5, -2, -0.5]);

      const a = mapRange(
        () => 0,
        () => 2,
        () => 0.2,
        n => n,
      )();
      for (let n = 0, i = 0; i < 10; n += 0.2, i++) {
        expect(a[i]).toBe(n);
      }

      expect(
        mapRange(
          () => 5,
          () => -5,
          () => 2,
          n => n,
        )(),
      ).toEqual([5, 3, 1, -1, -3]);

      expect(
        mapRange(
          () => 0,
          () => 0.5,
          () => 1,
          n => n,
        )(),
      ).toEqual([0]);

      expect(
        mapRange(
          () => 0.5,
          () => 0,
          () => 1,
          n => n,
        )(),
      ).toEqual([0.5]);

      dispose();
    }));

  it("updates to correct array", () => {
    const [start, setStart] = createSignal(-3.5);
    const [to, setTo] = createSignal(0.2);
    const [step, setStep] = createSignal(1.5);

    const [dispose, mapped] = createRoot(
      dispose => [dispose, mapRange(start, to, step, n => n)] as const,
    );

    expect(mapped()).toEqual([-3.5, -2, -0.5]);

    setStart(0);
    setTo(2);
    setStep(0.2);
    flush();
    const a = mapped();
    for (let n = 0, i = 0; i < 10; n += 0.2, i++) {
      expect(a[i]).toBe(n);
    }

    setStart(5);
    setTo(-5);
    setStep(2);
    flush();
    expect(mapped()).toEqual([5, 3, 1, -1, -3]);

    dispose();
  });

  it("maps only added numbers", () => {
    const [start, setStart] = createSignal(4);
    const [to, setTo] = createSignal(8);
    const [step, setStep] = createSignal(1);
    const captured: (string | number)[] = [];

    const [dispose, mapped] = createRoot(
      dispose =>
        [
          dispose,
          mapRange(start, to, step, n => {
            captured.push(n);
          }),
        ] as const,
    );

    mapped();
    expect(captured).toEqual([4, 5, 6, 7]);

    setStart(6);
    setTo(9);
    flush();
    mapped();
    expect(captured).toEqual([4, 5, 6, 7, 8]);

    setStart(4);
    setTo(7);
    flush();
    mapped();
    expect(captured).toEqual([4, 5, 6, 7, 8, 4, 5]);

    setStart(3);
    setStep(1.5);
    flush();
    mapped();
    expect(captured).toEqual([4, 5, 6, 7, 8, 4, 5, 3, 4.5]);

    dispose();
  });

  it("maps only added numbers when the direction changes", () => {
    const [start, setStart] = createSignal(0);
    const [to, setTo] = createSignal(4);
    const captured: number[] = [];

    const [dispose, mapped] = createRoot(
      dispose =>
        [
          dispose,
          mapRange(
            start,
            to,
            () => 1,
            n => {
              captured.push(n);
              return n;
            },
          ),
        ] as const,
    );

    expect(mapped()).toEqual([0, 1, 2, 3]);

    setStart(4);
    setTo(1);
    flush();
    expect(mapped()).toEqual([4, 3, 2]);
    expect(captured).toEqual([0, 1, 2, 3, 4]);

    dispose();
  });

  it("keeps the number of items when a fractional range updates", () => {
    const [to, setTo] = createSignal(0.5);

    const [dispose, mapped] = createRoot(
      dispose =>
        [
          dispose,
          mapRange(
            () => 1,
            to,
            () => 0.1,
            n => n,
          ),
        ] as const,
    );

    expect(mapped()).toHaveLength(5);

    setTo(0);
    flush();
    expect(mapped()).toHaveLength(10);
    expect(mapped()[0]).toBe(1);

    dispose();
  });

  it("keeps the items of a fractional range which did not change", () =>
    createRoot(dispose => {
      let created = 0;
      const mapped = mapRange(
        () => 0.8,
        () => -0.8,
        () => 0.3,
        () => created++,
      );
      expect(mapped()).toHaveLength(6);
      mapped();
      expect(created).toBe(6);
      dispose();
    }));

  it("disposes new items if mapping another one fails", () =>
    createRoot(dispose => {
      let live = 0;
      const mapped = mapRange(
        () => 0,
        () => 3,
        () => 1,
        n => {
          if (n === 1) throw new Error("test");
          live++;
          onCleanup(() => live--);
        },
      );
      expect(mapped).toThrow("test");
      expect(live).toBe(0);
      dispose();
    }));

  it("disposes on remove and cleanup", () => {
    const [start, setStart] = createSignal(4);
    const [to, setTo] = createSignal(8);
    const [step, setStep] = createSignal(1);
    const captured: (string | number)[] = [];

    const [dispose, mapped] = createRoot(
      dispose =>
        [
          dispose,
          mapRange(start, to, step, n => {
            onCleanup(() => captured.push(n));
          }),
        ] as const,
    );

    mapped();
    expect(captured).toEqual([]);

    setStart(6);
    setTo(9);
    flush();
    mapped();
    expect(captured).toEqual([4, 5]);

    setStart(4);
    setTo(7);
    flush();
    mapped();
    expect(captured).toEqual([4, 5, 7, 8]);

    setStart(3);
    setStep(1.5);
    flush();
    mapped();
    expect(captured).toEqual([4, 5, 7, 8, 4, 5]);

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
          mapRange<string | number>(start, to, step, n => n, { fallback: () => "fb" }),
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

  it("updates a memo when an empty range gets items again", () => {
    const [to, setTo] = createSignal(2);
    const [text, dispose] = createRoot(dispose => {
      const mapped = createMemo(
        mapRange(
          () => 0,
          to,
          () => 1,
          n => n,
        ),
      );
      return [createMemo(() => mapped().join()), dispose] as const;
    });
    const read = (n: number) => (setTo(n), flush(), text());

    expect(text()).toBe("0,1");
    expect(read(0)).toBe("");
    expect(read(3)).toBe("0,1,2");

    dispose();
  });
});
