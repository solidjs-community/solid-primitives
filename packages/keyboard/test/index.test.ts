import { renderHydrationRoundTrip } from "../../../scripts/test-utils/hydration-harness.ts";
import { createEffect, createRoot, createSignal, flush } from "solid-js";
import { describe, test, expect } from "vitest";
import {
  createKeyDown,
  createKeyHold,
  createShortcut,
  useKeyDownEvent,
  useKeyDownList,
  useCurrentlyHeldKey,
  useKeyDownSequence,
} from "../src/index.js";

const dispatchKeyEvent = (
  key: string,
  type: "keydown" | "keyup",
  extra: Partial<KeyboardEvent> = {},
) => {
  const ev = new Event(type, { cancelable: true, bubbles: true }) as any;
  ev.key = key;
  Object.assign(ev, extra);
  window.dispatchEvent(ev);
  return ev as KeyboardEvent;
};

// Dispatches on a specific element (bubbling to the window listener) instead of
// window directly, so `event.target` reflects the focused element under test.
const dispatchKeyEventOn = (
  target: EventTarget,
  key: string,
  type: "keydown" | "keyup",
  extra: Partial<KeyboardEvent> = {},
) => {
  const ev = new Event(type, { cancelable: true, bubbles: true }) as any;
  ev.key = key;
  Object.assign(ev, extra);
  target.dispatchEvent(ev);
  return ev as KeyboardEvent;
};

describe("keys with an unavailable physical code (virtual/IME keyboards)", () => {
  for (const code of ["Unidentified", ""]) {
    for (const order of ["same", "reverse"] as const) {
      const tag = `code=${JSON.stringify(code)}, release ${order}`;
      const release = () => {
        if (order === "same") {
          dispatchKeyEvent("a", "keyup", { code });
          dispatchKeyEvent("b", "keyup", { code });
        } else {
          dispatchKeyEvent("b", "keyup", { code });
          dispatchKeyEvent("a", "keyup", { code });
        }
      };

      test(`useKeyDownList leaves an empty list: ${tag}`, () =>
        createRoot(dispose => {
          const keys = useKeyDownList();
          dispatchKeyEvent("a", "keydown", { code });
          flush();
          dispatchKeyEvent("b", "keydown", { code });
          flush();
          expect(keys()).toEqual(["A", "B"]);
          if (order === "same") {
            dispatchKeyEvent("a", "keyup", { code });
            flush();
            dispatchKeyEvent("b", "keyup", { code });
          } else {
            dispatchKeyEvent("b", "keyup", { code });
            flush();
            dispatchKeyEvent("a", "keyup", { code });
          }
          flush();
          expect(keys()).toEqual([]);
          dispose();
        }));

      test(`createShortcut state is clean afterwards: ${tag}`, () =>
        createRoot(dispose => {
          let fired = 0;
          createShortcut(["B"], () => fired++);
          dispatchKeyEvent("a", "keydown", { code });
          dispatchKeyEvent("b", "keydown", { code });
          release();
          // a stuck "A" would make the held set [A, B] and block a lone B
          dispatchKeyEvent("b", "keydown", { code });
          dispatchKeyEvent("b", "keyup", { code });
          expect(fired).toBe(1);
          dispose();
        }));
    }
  }
});

describe("key value changes between keydown and keyup", () => {
  const releaseCases: [string, "shift-first" | "digit-first", string, string, string, string][] = [
    ["Shift+1", "shift-first", "!", "1", "Digit1", "!"],
    ["Shift+1", "digit-first", "!", "1", "Digit1", "!"],
    ["Shift+A", "shift-first", "A", "a", "KeyA", "A"],
    ["Shift+A", "digit-first", "A", "a", "KeyA", "A"],
  ];

  for (const [name, order, downKey, upKey, code, expected] of releaseCases) {
    test(`useKeyDownList: ${name}, ${order}`, () =>
      createRoot(dispose => {
        const keys = useKeyDownList();
        dispatchKeyEvent("Shift", "keydown", { code: "ShiftLeft", shiftKey: true });
        dispatchKeyEvent(downKey, "keydown", { code, shiftKey: true });
        flush();
        expect(keys()).toEqual(["SHIFT", expected]);
        if (order === "shift-first") {
          dispatchKeyEvent("Shift", "keyup", { code: "ShiftLeft" });
          dispatchKeyEvent(upKey, "keyup", { code });
        } else {
          dispatchKeyEvent(downKey, "keyup", { code, shiftKey: true });
          dispatchKeyEvent("Shift", "keyup", { code: "ShiftLeft" });
        }
        flush();
        expect(keys()).toEqual([]);
        dispose();
      }));

    test(`createShortcut: ${name}, ${order}`, () =>
      createRoot(dispose => {
        let fired = 0;
        createShortcut(["X"], () => fired++);
        dispatchKeyEvent("Shift", "keydown", { code: "ShiftLeft", shiftKey: true });
        dispatchKeyEvent(downKey, "keydown", { code, shiftKey: true });
        if (order === "shift-first") {
          dispatchKeyEvent("Shift", "keyup", { code: "ShiftLeft" });
          dispatchKeyEvent(upKey, "keyup", { code });
        } else {
          dispatchKeyEvent(downKey, "keyup", { code, shiftKey: true });
          dispatchKeyEvent("Shift", "keyup", { code: "ShiftLeft" });
        }
        dispatchKeyEvent("x", "keydown", { code: "KeyX" });
        dispatchKeyEvent("x", "keyup", { code: "KeyX" });
        expect(fired).toBe(1);
        dispose();
      }));
  }

  test("useKeyDownList: Meta keyup still clears all keys", () =>
    createRoot(dispose => {
      const keys = useKeyDownList();
      dispatchKeyEvent("Meta", "keydown", { code: "MetaLeft", metaKey: true });
      dispatchKeyEvent("k", "keydown", { code: "KeyK", metaKey: true });
      flush();
      expect(keys()).toEqual(["META", "K"]);
      dispatchKeyEvent("Meta", "keyup", { code: "MetaLeft" });
      flush();
      expect(keys()).toEqual([]);
      dispose();
    }));
});

describe("useKeyDownList", () => {
  test("returns a list of currently held keys", () =>
    createRoot(dispose => {
      const keys = useKeyDownList();
      expect(keys()).toEqual([]);

      dispatchKeyEvent("a", "keydown");
      flush();
      expect(keys()).toEqual(["A"]);

      dispatchKeyEvent("a", "keyup");
      flush();
      expect(keys()).toEqual([]);

      dispatchKeyEvent("Alt", "keydown");
      flush();
      dispatchKeyEvent("q", "keydown");
      flush();
      expect(keys()).toEqual(["ALT", "Q"]);

      dispatchKeyEvent("Alt", "keyup");
      flush();
      dispatchKeyEvent("q", "keyup");
      flush();
      expect(keys()).toEqual([]);

      dispose();
    }));

  // https://github.com/solidjs-community/solid-primitives/issues/269
  // macOS never fires `keyup` for other keys held down together with Meta —
  // only Meta's own keyup arrives — so releasing Meta must clear the whole
  // list, or the other key's stale state corrupts the next press.
  test("clears all keys when Meta is released (macOS suppresses keyup for keys held with Meta)", () =>
    createRoot(dispose => {
      const keys = useKeyDownList();

      dispatchKeyEvent("Meta", "keydown", { metaKey: true });
      flush();
      dispatchKeyEvent("k", "keydown", { metaKey: true });
      flush();
      expect(keys()).toEqual(["META", "K"]);

      // macOS quirk: only Meta's keyup fires; "k" never gets its own keyup
      dispatchKeyEvent("Meta", "keyup");
      flush();
      expect(keys()).toEqual([]);

      dispose();
    }));

  test("useKeyDownEvent tracks the last keydown event", () =>
    createRoot(dispose => {
      const event = useKeyDownEvent();

      dispatchKeyEvent("a", "keydown");
      flush();
      expect(event()).instanceOf(Event);
      expect(event()!.key).toBe("a");

      dispatchKeyEvent("Alt", "keydown");
      flush();
      expect(event()!.key).toBe("Alt");

      dispatchKeyEvent("Alt", "keyup");
      dispatchKeyEvent("a", "keyup");
      flush();
      expect(event()!.key).toBe("Alt");

      dispose();
    }));
});

describe("useCurrentlyHeldKey", () => {
  test("returns currently held key", () =>
    createRoot(dispose => {
      const key = useCurrentlyHeldKey();
      expect(key()).toBe(null);

      dispatchKeyEvent("a", "keydown");
      flush();
      expect(key()).toBe("A");

      dispatchKeyEvent("a", "keyup");
      flush();
      expect(key()).toBe(null);

      dispatchKeyEvent("Alt", "keydown");
      flush();
      expect(key()).toBe("ALT");
      dispatchKeyEvent("q", "keydown");
      flush();
      expect(key()).toBe(null);

      dispatchKeyEvent("Alt", "keyup");
      flush();
      expect(key()).toBe(null);
      dispatchKeyEvent("q", "keyup");
      flush();
      expect(key()).toBe(null);

      dispose();
    }));
});

describe("useKeyDownSequence", () => {
  test("returns sequence of pressing currently held keys", () =>
    createRoot(dispose => {
      const sequence = useKeyDownSequence();
      expect(sequence()).toEqual([]);

      dispatchKeyEvent("a", "keydown");
      flush();
      expect(sequence()).toEqual([["A"]]);

      dispatchKeyEvent("a", "keyup");
      flush();
      expect(sequence()).toEqual([]);

      dispatchKeyEvent("Alt", "keydown");
      flush();
      expect(sequence()).toEqual([["ALT"]]);
      dispatchKeyEvent("q", "keydown");
      flush();
      expect(sequence()).toEqual([["ALT"], ["ALT", "Q"]]);

      dispatchKeyEvent("Alt", "keyup");
      flush();
      expect(sequence()).toEqual([["ALT"], ["ALT", "Q"], ["Q"]]);
      dispatchKeyEvent("q", "keyup");
      flush();
      expect(sequence()).toEqual([]);

      dispose();
    }));
});

describe("createKeyHold", () => {
  test("returns a boolean of is the wanted key pressed", () =>
    createRoot(dispose => {
      const isHeld = createKeyHold("ALT");
      expect(isHeld()).toBe(false);

      dispatchKeyEvent("ALT", "keydown");
      flush();
      expect(isHeld()).toBe(true);

      dispatchKeyEvent("a", "keyup");
      flush();
      expect(isHeld()).toBe(false);

      dispose();
    }));

  test("readers don't re-run when other keys change", () => {
    const log: boolean[] = [];
    const dispose = createRoot(dispose => {
      const isHeld = createKeyHold("ALT", { preventDefault: false });
      createEffect(isHeld, v => void log.push(v));
      return dispose;
    });
    flush();
    for (const key of ["a", "b", "ALT"]) {
      dispatchKeyEvent(key, "keydown");
      flush();
      dispatchKeyEvent(key, "keyup");
      flush();
    }
    expect(log).toEqual([false, true, false]);
    dispose();
  });
});

describe("createKeyDown", () => {
  // createKeyDown listens on document; events dispatched on window don't reach document listeners
  const dispatchDocumentKeyEvent = (key: string) => {
    const ev = new Event("keydown") as any;
    ev.key = key;
    document.dispatchEvent(ev);
  };

  test("fires callback when the matching key is pressed", () =>
    createRoot(dispose => {
      let fired = 0;
      createKeyDown("Escape", () => fired++);
      flush();

      dispatchDocumentKeyEvent("Escape");
      expect(fired).toBe(1);

      dispatchDocumentKeyEvent("Escape");
      expect(fired).toBe(2);

      dispose();
    }));

  test("does not fire for other keys", () =>
    createRoot(dispose => {
      let fired = 0;
      createKeyDown("Escape", () => fired++);
      flush();

      dispatchDocumentKeyEvent("Enter");
      dispatchDocumentKeyEvent("a");
      expect(fired).toBe(0);

      dispose();
    }));

  test("passes the keyboard event to the callback", () =>
    createRoot(dispose => {
      let received: KeyboardEvent | undefined;
      createKeyDown("Enter", e => (received = e));
      flush();

      dispatchDocumentKeyEvent("Enter");
      expect(received).toBeDefined();
      expect((received as any).key).toBe("Enter");

      dispose();
    }));

  test("disabled option prevents the callback from firing", () =>
    createRoot(dispose => {
      let fired = 0;
      createKeyDown("Escape", () => fired++, { disabled: true });
      flush();

      dispatchDocumentKeyEvent("Escape");
      expect(fired).toBe(0);

      dispose();
    }));

  test("disabled as accessor — reactively enables/disables the listener", () =>
    createRoot(dispose => {
      let fired = 0;
      // ownedWrite: true because the setter is called inside createRoot (an owned scope)
      const [disabled, setDisabled] = createSignal(true, { ownedWrite: true });
      createKeyDown("Escape", () => fired++, { disabled });
      flush();

      dispatchDocumentKeyEvent("Escape");
      expect(fired).toBe(0);

      setDisabled(false);
      flush();
      dispatchDocumentKeyEvent("Escape");
      expect(fired).toBe(1);

      dispose();
    }));

  test("removes the listener when disposed", () =>
    createRoot(dispose => {
      let fired = 0;
      createKeyDown("Escape", () => fired++);
      flush();

      dispose();
      dispatchDocumentKeyEvent("Escape");
      expect(fired).toBe(0);
    }));
});

describe("createShortcut", () => {
  test("fires callback when shortcut keys are pressed", () =>
    createRoot(dispose => {
      let fired = 0;
      createShortcut(["Control", "Shift", "A"], () => fired++);

      dispatchKeyEvent("Control", "keydown");
      dispatchKeyEvent("Shift", "keydown");
      dispatchKeyEvent("a", "keydown");
      expect(fired).toBe(1);

      dispatchKeyEvent("a", "keyup");
      dispatchKeyEvent("Shift", "keyup");
      dispatchKeyEvent("Control", "keyup");

      dispose();
    }));

  test("does not fire for partial key combinations", () =>
    createRoot(dispose => {
      let fired = 0;
      createShortcut(["Control", "A"], () => fired++);

      dispatchKeyEvent("Control", "keydown");
      expect(fired).toBe(0);

      dispatchKeyEvent("Control", "keyup");

      dispose();
    }));

  test("requireReset — fires only once until keys are released", () =>
    createRoot(dispose => {
      let fired = 0;
      createShortcut(["Control", "A"], () => fired++, { requireReset: false });

      dispatchKeyEvent("Control", "keydown");
      dispatchKeyEvent("a", "keydown");
      expect(fired).toBe(1);

      dispatchKeyEvent("a", "keyup");
      dispatchKeyEvent("a", "keydown");
      expect(fired).toBe(2);

      dispatchKeyEvent("Control", "keyup");
      dispatchKeyEvent("a", "keyup");

      dispose();
    }));

  // https://github.com/solidjs-community/solid-primitives/issues/269
  // macOS never fires `keyup` for other keys held down together with Meta —
  // only Meta's own keyup arrives — so a naive implementation accumulates
  // stale key state and fails (silently skipping preventDefault) on the
  // second press of the same Meta shortcut.
  test("repeated Meta shortcut presses keep working (macOS suppresses keyup for keys held with Meta)", () =>
    createRoot(dispose => {
      let fired = 0;
      createShortcut(["Meta", "P"], () => fired++);

      dispatchKeyEvent("Meta", "keydown", { metaKey: true });
      const p1 = dispatchKeyEvent("p", "keydown", { metaKey: true });
      expect(fired).toBe(1);
      expect(p1.defaultPrevented).toBe(true);

      // macOS quirk: only Meta's keyup fires; "p" never gets its own keyup
      dispatchKeyEvent("Meta", "keyup");

      dispatchKeyEvent("Meta", "keydown", { metaKey: true });
      const p2 = dispatchKeyEvent("p", "keydown", { metaKey: true });
      expect(fired).toBe(2);
      expect(p2.defaultPrevented).toBe(true);

      dispose();
    }));

  // https://github.com/solidjs-community/solid-primitives/issues/475
  describe("ignoreWithinInputs", () => {
    test("does not fire while focus is on an input", () =>
      createRoot(dispose => {
        const input = document.createElement("input");
        document.body.appendChild(input);
        let fired = 0;
        createShortcut(["S"], () => fired++, { ignoreWithinInputs: true });

        const ev = dispatchKeyEventOn(input, "s", "keydown");
        expect(fired).toBe(0);
        expect(ev.defaultPrevented).toBe(false);

        dispatchKeyEventOn(input, "s", "keyup");
        input.remove();
        dispose();
      }));

    test("does not fire while focus is on a textarea or select", () =>
      createRoot(dispose => {
        const textarea = document.createElement("textarea");
        const select = document.createElement("select");
        document.body.append(textarea, select);

        let fired = 0;
        createShortcut(["S"], () => fired++, { ignoreWithinInputs: true });

        for (const el of [textarea, select]) {
          dispatchKeyEventOn(el, "s", "keydown");
          dispatchKeyEventOn(el, "s", "keyup");
        }
        expect(fired).toBe(0);

        textarea.remove();
        select.remove();
        dispose();
      }));

    // jsdom doesn't implement `isContentEditable` (always undefined), so it's stubbed here
    // to exercise the branch as it behaves in a real browser.
    test("does not fire while focus is inside a contenteditable element", () =>
      createRoot(dispose => {
        const editableDiv = document.createElement("div");
        Object.defineProperty(editableDiv, "isContentEditable", { value: true });
        document.body.appendChild(editableDiv);

        let fired = 0;
        createShortcut(["S"], () => fired++, { ignoreWithinInputs: true });

        dispatchKeyEventOn(editableDiv, "s", "keydown");
        dispatchKeyEventOn(editableDiv, "s", "keyup");
        expect(fired).toBe(0);

        editableDiv.remove();
        dispose();
      }));

    test("still fires when focus is outside any input", () =>
      createRoot(dispose => {
        let fired = 0;
        createShortcut(["S"], () => fired++, { ignoreWithinInputs: true });

        dispatchKeyEventOn(document.body, "s", "keydown");
        expect(fired).toBe(1);

        dispatchKeyEventOn(document.body, "s", "keyup");
        dispose();
      }));

    test("fires normally when the option is not set, even from an input", () =>
      createRoot(dispose => {
        const input = document.createElement("input");
        document.body.appendChild(input);
        let fired = 0;
        createShortcut(["S"], () => fired++);

        dispatchKeyEventOn(input, "s", "keydown");
        expect(fired).toBe(1);

        dispatchKeyEventOn(input, "s", "keyup");
        input.remove();
        dispose();
      }));
  });

  // https://github.com/solidjs-community/solid-primitives/issues/663
  describe("anyOrder", () => {
    test("fires regardless of which modifier is pressed first", () =>
      createRoot(dispose => {
        let fired = 0;
        createShortcut(["Shift", "Control", "M"], () => fired++, { anyOrder: true });

        dispatchKeyEvent("Control", "keydown");
        dispatchKeyEvent("Shift", "keydown");
        dispatchKeyEvent("m", "keydown");
        expect(fired).toBe(1);

        dispatchKeyEvent("m", "keyup");
        dispatchKeyEvent("Shift", "keyup");
        dispatchKeyEvent("Control", "keyup");
        dispose();
      }));

    test("does not fire for a partial or unrelated key set", () =>
      createRoot(dispose => {
        let fired = 0;
        createShortcut(["Control", "Shift", "M"], () => fired++, { anyOrder: true });

        dispatchKeyEvent("Shift", "keydown");
        expect(fired).toBe(0);

        dispatchKeyEvent("q", "keydown");
        dispatchKeyEvent("Control", "keydown");
        dispatchKeyEvent("m", "keydown");
        expect(fired).toBe(0);

        dispatchKeyEvent("q", "keyup");
        dispatchKeyEvent("Shift", "keyup");
        dispatchKeyEvent("Control", "keyup");
        dispatchKeyEvent("m", "keyup");
        dispose();
      }));

    test("requireReset — fires only once until keys are released, in any order", () =>
      createRoot(dispose => {
        let fired = 0;
        createShortcut(["Control", "Shift", "M"], () => fired++, {
          anyOrder: true,
          requireReset: true,
        });

        dispatchKeyEvent("Shift", "keydown");
        dispatchKeyEvent("Control", "keydown");
        dispatchKeyEvent("m", "keydown");
        expect(fired).toBe(1);

        // still held — shouldn't refire
        dispatchKeyEvent("m", "keydown", { repeat: true });
        expect(fired).toBe(1);

        dispatchKeyEvent("m", "keyup");
        dispatchKeyEvent("Shift", "keyup");
        dispatchKeyEvent("Control", "keyup");

        dispatchKeyEvent("Control", "keydown");
        dispatchKeyEvent("Shift", "keydown");
        dispatchKeyEvent("m", "keydown");
        expect(fired).toBe(2);

        dispatchKeyEvent("m", "keyup");
        dispatchKeyEvent("Shift", "keyup");
        dispatchKeyEvent("Control", "keyup");
        dispose();
      }));

    test("defaults to order-sensitive matching when not set", () =>
      createRoot(dispose => {
        let fired = 0;
        createShortcut(["Control", "Shift", "M"], () => fired++);

        dispatchKeyEvent("Shift", "keydown");
        dispatchKeyEvent("Control", "keydown");
        dispatchKeyEvent("m", "keydown");
        expect(fired).toBe(0);

        dispatchKeyEvent("m", "keyup");
        dispatchKeyEvent("Shift", "keyup");
        dispatchKeyEvent("Control", "keyup");
        dispose();
      }));
  });
});

test("hydrates primitive output and its following sibling", async () => {
  const result = await renderHydrationRoundTrip(
    `
    import { createKeyDown } from "@solid-primitives/keyboard";
    function Child() { createKeyDown("Escape", () => {}); return <button ref={el => el.dataset.bound = "child"}>child</button>; }
    export default function App() { return <><Child /><span ref={el => el.dataset.bound = "sibling"}>sibling</span></>; }
  `,
    import.meta.dirname,
  );
  try {
    expect(result.consoleMessages).toEqual([]);
    expect(result.container.querySelector("button")).toBe(result.serverNodes[0]);
    expect(result.container.querySelector("span")).toBe(result.serverNodes[1]);
    expect((result.serverNodes[0] as HTMLElement).dataset.bound).toBe("child");
    expect((result.serverNodes[1] as HTMLElement).dataset.bound).toBe("sibling");
  } finally {
    result.cleanup();
  }
});
