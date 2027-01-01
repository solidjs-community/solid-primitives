import { describe, expect, it } from "vitest";

import { render } from "@solidjs/web";

import { createSelection, getTextNodes } from "../src/index.js";
import { createRoot, flush, type JSX } from "solid-js";

describe("getTextNodes", () => {
  it("returns the text nodes inside the node in order, but not the ones after it", () => {
    const container = document.createElement("div");
    container.innerHTML = "<div>Hello, <b>World</b>!</div><button>Save</button> now";
    const text = (node: Node) => getTextNodes(node).map(text => text.textContent);

    expect(text(container.querySelector("div")!)).toEqual(["Hello, ", "World", "!"]);
    expect(text(container.querySelector("b")!)).toEqual(["World"]);
    expect(text(container)).toEqual(["Hello, ", "World", "!", "Save", " now"]);
  });
});

describe("createSelection", () => {
  const renderTest = (component: () => JSX.Element) => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const unmount = render(component, container);
    return {
      container,
      unmount: () => {
        unmount();
        document.body.removeChild(container);
      },
    };
  };

  it("reads selection from input", () => {
    createRoot(dispose => {
      let unmount: (() => void) | undefined;
      try {
        const [selection] = createSelection();
        expect(selection()).toEqual([null, NaN, NaN]);
        const rendered = renderTest(() => <input type="text" value="testing" />);
        unmount = rendered.unmount;
        const input = rendered.container.querySelector("input") as HTMLInputElement;
        expect(input).toBeInstanceOf(HTMLInputElement);
        input.focus();
        input.setSelectionRange(1, 3);
        input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, cancelable: false }));
        flush();
        expect(selection()).toEqual([input, 1, 3]);
      } finally {
        unmount?.();
        dispose();
      }
    });
  });

  it("writes selection to an input", () => {
    createRoot(dispose => {
      let unmount: (() => void) | undefined;
      try {
        const [, setSelection] = createSelection();
        const rendered = renderTest(() => <input type="text" value="testing" />);
        unmount = rendered.unmount;
        const input = rendered.container.querySelector("input") as HTMLInputElement;
        expect(input).toBeInstanceOf(HTMLInputElement);
        setSelection([input, 2, 5]);
        flush();
        expect(input.selectionStart).toBe(2);
        expect(input.selectionEnd).toBe(5);
      } finally {
        unmount?.();
        dispose();
      }
    });
  });

  it("restores the focus of an input that has no text selection", () => {
    createRoot(dispose => {
      let unmount: (() => void) | undefined;
      try {
        const [selection, setSelection] = createSelection();
        const rendered = renderTest(() => <input type="number" value="12" />);
        unmount = rendered.unmount;
        const input = rendered.container.querySelector("input") as HTMLInputElement;
        input.focus();
        document.dispatchEvent(new Event("selectionchange"));
        flush();
        const saved = selection();
        expect(saved).toEqual([input, NaN, NaN]);
        input.blur();
        document.dispatchEvent(new Event("click"));
        flush();
        expect(selection()).toEqual([null, NaN, NaN]);
        setSelection(saved);
        flush();
        expect(document.activeElement).toBe(input);
        expect(selection()).toEqual([input, NaN, NaN]);
      } finally {
        unmount?.();
        dispose();
      }
    });
  });

  it("reads selection from textarea", () => {
    createRoot(dispose => {
      let unmount: (() => void) | undefined;
      try {
        const [selection] = createSelection();
        expect(selection()).toEqual([null, NaN, NaN]);
        const rendered = renderTest(() => <textarea>testing</textarea>);
        unmount = rendered.unmount;
        const textarea = rendered.container.querySelector("textarea") as HTMLTextAreaElement;
        expect(textarea).toBeInstanceOf(HTMLTextAreaElement);
        textarea.focus();
        textarea.setSelectionRange(2, 5);
        textarea.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, cancelable: false }));
        flush();
        expect(selection()).toEqual([textarea, 2, 5]);
      } finally {
        unmount?.();
        dispose();
      }
    });
  });

  it("writes selection to a textarea", () => {
    createRoot(dispose => {
      let unmount: (() => void) | undefined;
      try {
        const [, setSelection] = createSelection();
        const rendered = renderTest(() => <textarea>testing</textarea>);
        unmount = rendered.unmount;
        const textarea = rendered.container.querySelector("textarea") as HTMLTextAreaElement;
        expect(textarea).toBeInstanceOf(HTMLTextAreaElement);
        setSelection([textarea, 2, 5]);
        flush();
        expect(textarea.selectionStart).toBe(2);
        expect(textarea.selectionEnd).toBe(5);
      } finally {
        unmount?.();
        dispose();
      }
    });
  });

  it("reads selection from contentEditable div", () => {
    createRoot(dispose => {
      let unmount: (() => void) | undefined;
      try {
        const [selection] = createSelection();
        expect(selection()).toEqual([null, NaN, NaN]);
        const rendered = renderTest(() => <div contenteditable>testing</div>);
        unmount = rendered.unmount;
        const div = rendered.container.querySelector("div") as HTMLDivElement;
        expect(div).toBeInstanceOf(HTMLDivElement);
        div.focus();
        window
          .getSelection()
          ?.addRange(
            (range => (
              range.setStart(div.firstChild!, 0),
              range.setEnd(div.firstChild!, 6),
              range
            ))(document.createRange()),
          );
        div.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, cancelable: false }));
        flush();
        if (selection()[0] !== null) {
          expect(selection()).toEqual([div, 0, 6]);
        }
      } finally {
        unmount?.();
        dispose();
      }
    });
  });

  it("writes selection to a contentEditable div", () => {
    createRoot(dispose => {
      let unmount: (() => void) | undefined;
      try {
        const [selection, setSelection] = createSelection();
        const rendered = renderTest(() => <div contenteditable>testing</div>);
        unmount = rendered.unmount;
        const div = rendered.container.querySelector("div") as HTMLDivElement;
        expect(div).toBeInstanceOf(HTMLDivElement);
        setSelection([div, 2, 5]);
        flush();
        if (selection()[0] !== null) {
          const range = window.getSelection()?.getRangeAt(0);
          expect(range?.startContainer).toBe(div.firstChild);
          expect(range?.startOffset).toBe(2);
          expect(range?.endOffset).toBe(5);
        }
      } finally {
        unmount?.();
        dispose();
      }
    });
  });

  describe("contentEditable range boundaries", () => {
    type Boundary = [node: Node, offset: number];

    // text after the editable element must never be counted
    const readRange = (
      html: string,
      getRange: (el: HTMLElement) => [Boundary, Boundary],
      contentEditable = "true",
    ) => {
      const { container, unmount } = renderTest(() => (
        <>
          <div />
          <p>after</p>
        </>
      ));
      const el = container.querySelector("div")!;
      // jsdom does not implement contentEditable
      el.contentEditable = contentEditable;
      el.innerHTML = html;
      const [selection, dispose] = createRoot(dispose => [createSelection()[0], dispose]);
      try {
        flush();
        const [start, end] = getRange(el);
        window.getSelection()!.setBaseAndExtent(...start, ...end);
        document.dispatchEvent(new Event("selectionchange"));
        flush();
        const [node, ...offsets] = selection();
        expect(node).toBe(el);
        return offsets;
      } finally {
        dispose();
        window.getSelection()!.removeAllRanges();
        unmount();
      }
    };

    const contents = (el: Node): [Boundary, Boundary] => [
      [el, 0],
      [el, el.childNodes.length],
    ];
    const caret = (node: Node, offset: number): [Boundary, Boundary] => [
      [node, offset],
      [node, offset],
    ];

    it.each<[string, string, (el: HTMLElement) => [Boundary, Boundary], [number, number]]>([
      ["all of a plain text", "Hello world", contents, [0, 11]],
      ["all of nested elements", "Hello, <b>World</b>!", contents, [0, 13]],
      ["a nested element", "Hello, <b>World</b>!", el => contents(el.children[0]!), [7, 12]],
      [
        "a paragraph up to the start of the next one",
        "<p>one</p><p>two</p>",
        el => [
          [el.children[0]!.firstChild!, 0],
          [el.children[1]!, 0],
        ],
        [0, 3],
      ],
      ["a caret between children", "one<br>two", el => caret(el, 2), [3, 3]],
      ["a caret on an empty line", "one<p><br></p>two", el => caret(el.children[0]!, 0), [3, 3]],
      [
        "text nodes",
        "Hello, <b>World</b>!",
        el => [
          [el.firstChild!, 2],
          [el.children[0]!.firstChild!, 3],
        ],
        [2, 10],
      ],
      ["an element without text", "<br>", el => caret(el, 0), [NaN, NaN]],
    ])("reads the text offsets of %s", (_, html, getRange, expected) => {
      expect(readRange(html, getRange)).toEqual(expected);
    });

    it("reads the text offsets in a plaintext-only element", () => {
      expect(readRange("Hello world", contents, "plaintext-only")).toEqual([0, 11]);
    });
  });
});
