import { afterEach, describe, expect, it } from "vitest";
import { flush } from "solid-js";
import { render } from "@solidjs/web";
import { createPressKeepsFocus } from "../src/index.js";

const fire = (el: Element, type: string) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  return e;
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("createPressKeepsFocus as a JSX ref", () => {
  it("attaches listeners in render() and removes them on dispose", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const editor = document.createElement("div");
    editor.tabIndex = 0;
    document.body.appendChild(editor);
    editor.focus();

    const dispose = render(
      () => (
        <div id="bar" ref={createPressKeepsFocus()}>
          <button id="bold">B</button>
        </div>
      ),
      container,
    );
    flush();

    const bold = container.querySelector("#bold")!;
    expect(fire(bold, "pointerdown").defaultPrevented).toBe(true);
    expect(fire(bold, "mousedown").defaultPrevented).toBe(true);

    dispose();
    expect(fire(bold, "pointerdown").defaultPrevented).toBe(false);
  });

  it("works with a ref factory shared by several elements", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const editor = document.createElement("div");
    editor.tabIndex = 0;
    document.body.appendChild(editor);
    editor.focus();

    const dispose = render(() => {
      const ref = createPressKeepsFocus();
      return (
        <>
          <button id="a" ref={ref}>
            A
          </button>
          <button id="b" ref={ref}>
            B
          </button>
        </>
      );
    }, container);
    flush();

    const a = container.querySelector("#a")!;
    const b = container.querySelector("#b")!;
    expect(fire(a, "mousedown").defaultPrevented).toBe(true);
    expect(fire(b, "mousedown").defaultPrevented).toBe(true);
    dispose();
    expect(fire(a, "mousedown").defaultPrevented).toBe(false);
    expect(fire(b, "mousedown").defaultPrevented).toBe(false);
  });
});
