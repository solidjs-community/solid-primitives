import { describe, test, expect, afterEach } from "vitest";
import { createRoot, createSignal, flush } from "solid-js";
import { render } from "@solidjs/web";
import { createFocusSignal, makeFocusListener } from "../src/index.js";

const mount = () => {
  const el = document.createElement("input");
  document.body.appendChild(el);
  return el;
};

afterEach(() => {
  (document.activeElement as HTMLElement | null)?.blur?.();
  document.body.innerHTML = "";
});

describe("makeFocusListener", () => {
  test("calls back on focus and blur, and the returned fn removes listeners", () => {
    const el = mount();
    const calls: boolean[] = [];
    const clear = makeFocusListener(el, v => calls.push(v));

    el.focus();
    el.blur();
    expect(calls).toEqual([true, false]);

    clear();
    el.focus();
    expect(calls).toEqual([true, false]);
  });

  test("listeners are removed when the owner is disposed", () => {
    const el = mount();
    const calls: boolean[] = [];
    const dispose = createRoot(dispose => {
      makeFocusListener(el, v => calls.push(v));
      return dispose;
    });
    el.focus();
    dispose();
    el.blur();
    expect(calls).toEqual([true]);
  });

  test("README example: elements created in the component body", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const calls: string[] = [];
    let a!: HTMLInputElement;
    const Demo = () => {
      a = (<input />) as HTMLInputElement;
      makeFocusListener(a, focused => calls.push(focused ? "focus" : "blur"));
      return a;
    };
    const dispose = render(() => <Demo />, container);
    a.focus();
    a.blur();
    expect(calls).toEqual(["focus", "blur"]);
    dispose();
    a.focus();
    expect(calls).toEqual(["focus", "blur"]);
  });
});

describe("createFocusSignal", () => {
  test("direct element", () => {
    const el = mount();
    const { isFocused, dispose } = createRoot(dispose => ({
      isFocused: createFocusSignal(el),
      dispose,
    }));
    flush();
    expect(isFocused()).toBe(false);
    el.focus();
    flush();
    expect(isFocused()).toBe(true);
    el.blur();
    flush();
    expect(isFocused()).toBe(false);
    dispose();
  });

  test("initial value is true when the element is already focused", () => {
    const el = mount();
    el.focus();
    const { isFocused: direct, dispose: d1 } = createRoot(dispose => ({
      isFocused: createFocusSignal(el),
      dispose,
    }));
    const { isFocused: accessor, dispose: d2 } = createRoot(dispose => ({
      isFocused: createFocusSignal(() => el),
      dispose,
    }));
    flush();
    expect(direct()).toBe(true);
    expect(accessor()).toBe(true);
    d1();
    d2();
  });

  test("accessor to a plain variable assigned after setup (ref pattern)", () => {
    let el: HTMLInputElement | undefined;
    const { isFocused, dispose } = createRoot(dispose => {
      const isFocused = createFocusSignal(() => el!);
      // what `ref={el}` does: assigned during JSX creation, after the primitive ran
      el = mount();
      return { isFocused, dispose };
    });
    flush();
    el!.focus();
    flush();
    expect(isFocused()).toBe(true);
    el!.blur();
    flush();
    expect(isFocused()).toBe(false);
    dispose();
  });

  test("tracks signals read after a plain ref in the accessor", () => {
    let el: HTMLInputElement | undefined;
    const [enabled, setEnabled] = createSignal(true);
    const { isFocused, dispose } = createRoot(dispose => {
      // `enabled()` is unreachable while `el` is undefined during setup
      const isFocused = createFocusSignal(() => el && enabled() && el);
      el = mount();
      return { isFocused, dispose };
    });
    flush();
    el!.focus();
    flush();
    expect(isFocused()).toBe(true);
    setEnabled(false);
    flush();
    expect(isFocused()).toBe(false);
    el!.blur();
    el!.focus();
    flush();
    expect(isFocused()).toBe(false);
    setEnabled(true);
    flush();
    expect(isFocused()).toBe(true);
    dispose();
  });

  test("signal accessor switches targets", () => {
    const a = mount();
    const b = mount();
    const [target, setTarget] = createSignal<HTMLElement>(a);
    const { isFocused, dispose } = createRoot(dispose => ({
      isFocused: createFocusSignal(target),
      dispose,
    }));
    flush();
    a.focus();
    flush();
    expect(isFocused()).toBe(true);
    setTarget(b);
    flush();
    // a is still focused but is no longer the target
    expect(isFocused()).toBe(false);
    b.focus();
    flush();
    expect(isFocused()).toBe(true);
    dispose();
  });

  test("README example: let ref + JSX ref", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    let read!: () => boolean;
    let input!: HTMLInputElement;
    const Demo = () => {
      let ref!: HTMLInputElement;
      const isFocused = createFocusSignal(() => ref);
      read = isFocused;
      return (
        <input
          ref={el => {
            ref = el;
            input = el;
          }}
        />
      );
    };
    const dispose = render(() => <Demo />, container);
    flush();
    input.focus();
    flush();
    expect(read()).toBe(true);
    input.blur();
    flush();
    expect(read()).toBe(false);
    dispose();
  });
});
