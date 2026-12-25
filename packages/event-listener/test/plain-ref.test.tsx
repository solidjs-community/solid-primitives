import { afterEach, describe, expect, test } from "vitest";
import { createEffect, createMemo, createRoot, createSignal, flush, OBSERVE, Show } from "solid-js";
import { attribution } from "solid-js/attribution";
import { render } from "@solidjs/web";
import { createEventListener, createEventListenerMap } from "../src/index.js";

const mount = () => {
  const el = document.createElement("div");
  document.body.appendChild(el);
  return el;
};

const click = (el: EventTarget) => el.dispatchEvent(new MouseEvent("click"));

afterEach(() => {
  document.body.innerHTML = "";
});

describe("createEventListener with a plain variable in the accessor", () => {
  test("attaches to a variable assigned after setup (ref pattern)", () => {
    let el!: HTMLDivElement;
    let clicks = 0;
    const dispose = createRoot(dispose => {
      createEventListener(
        () => el,
        "click",
        () => clicks++,
      );
      // what `ref={el}` does: assigned during JSX creation, after the primitive ran
      el = mount();
      return dispose;
    });
    flush();
    click(el);
    expect(clicks).toBe(1);

    dispose();
    click(el);
    expect(clicks).toBe(1);
  });

  test("README example: let ref + JSX ref", () => {
    let box!: HTMLDivElement;
    let setType!: (type: "click" | "dblclick") => void;
    let count = 0;
    const Demo = () => {
      let ref!: HTMLDivElement;
      const [type, set] = createSignal<"click" | "dblclick">("click");
      setType = set;
      createEventListener(
        () => ref,
        type,
        () => count++,
      );
      return (
        <div
          ref={el => {
            ref = el;
            box = el;
          }}
        />
      );
    };
    const dispose = render(() => <Demo />, mount());
    flush();
    click(box);
    expect(count).toBe(1);

    setType("dblclick");
    flush();
    click(box);
    expect(count).toBe(1);
    box.dispatchEvent(new MouseEvent("dblclick"));
    expect(count).toBe(2);
    dispose();
  });

  test("tracks signals read after a plain ref in the accessor", () => {
    let el: HTMLDivElement | undefined;
    let clicks = 0;
    const [enabled, setEnabled] = createSignal(true);
    const dispose = createRoot(dispose => {
      // `enabled()` is unreachable while `el` is undefined during setup
      createEventListener(
        () => (el && enabled() ? el : []),
        "click",
        () => clicks++,
      );
      el = mount();
      return dispose;
    });
    flush();
    click(el!);
    expect(clicks).toBe(1);

    setEnabled(false);
    flush();
    click(el!);
    expect(clicks).toBe(1);

    setEnabled(true);
    flush();
    click(el!);
    expect(clicks).toBe(2);
    dispose();
  });

  test("a `once` listener is called once, also by an event during mount", () => {
    const el = mount();
    let clicks = 0;
    const dispose = createRoot(dispose => {
      createEventListener(
        () => el,
        "click",
        () => clicks++,
        { once: true },
      );
      // runs in the same flush, right after the listener has been attached
      createEffect(
        () => {},
        () => {
          click(el);
        },
      );
      return dispose;
    });
    flush();
    expect(clicks).toBe(1);

    click(el);
    expect(clicks).toBe(1);
    dispose();
  });

  test("attaches to a ref inside a <Show> that opens during mount", () => {
    let el: HTMLDivElement | undefined;
    let clicks = 0;
    const [open, setOpen] = createSignal(false);
    const dispose = render(() => {
      createEventListener(
        () => (open() ? el : undefined),
        "click",
        () => clicks++,
      );
      createEffect(
        () => {},
        () => {
          setOpen(true);
        },
      );
      return (
        <Show when={open()}>
          <div ref={el} />
        </Show>
      );
    }, mount());
    flush();
    click(el!);
    expect(clicks).toBe(1);
    dispose();
  });

  test("waits for an async signal read after a plain ref in the accessor", async () => {
    let el: HTMLDivElement | undefined;
    let clicks = 0;
    let resolve!: (ready: boolean) => void;
    const dispose = createRoot(dispose => {
      const ready = createMemo(() => new Promise<boolean>(r => (resolve = r)));
      createEventListener(
        () => (el && ready() ? el : []),
        "click",
        () => clicks++,
      );
      el = mount();
      return dispose;
    });
    flush();
    click(el!);
    expect(clicks).toBe(0);

    resolve(true);
    await new Promise(r => setTimeout(r));
    flush();
    click(el!);
    expect(clicks).toBe(1);
    dispose();
  });

  test("attaches to the targets that are there while another one waits for an async signal", async () => {
    let el: HTMLDivElement | undefined;
    const other = mount();
    let clicks = 0;
    let resolve!: (ready: boolean) => void;
    const dispose = createRoot(dispose => {
      const ready = createMemo(() => new Promise<boolean>(r => (resolve = r)));
      createEventListener(
        () => [other, el && ready() ? el : undefined],
        "click",
        () => clicks++,
      );
      el = mount();
      return dispose;
    });
    flush();
    click(other);
    expect(clicks).toBe(1);
    click(el!);
    expect(clicks).toBe(1);

    resolve(true);
    await new Promise(r => setTimeout(r));
    flush();
    click(el!);
    expect(clicks).toBe(2);
    click(other);
    expect(clicks).toBe(3);

    dispose();
    click(el!);
    click(other);
    expect(clicks).toBe(3);
  });

  test("tracks a signal that is false when the plain ref is assigned", () => {
    let el: HTMLDivElement | undefined;
    const other = mount();
    let clicks = 0;
    const [enabled, setEnabled] = createSignal(false);
    const dispose = createRoot(dispose => {
      createEventListener(
        () => (el && enabled() ? el : []),
        "click",
        () => clicks++,
      );
      // the same next to a target that is there from the start
      createEventListener(
        () => [other, el && enabled() ? el : undefined],
        "click",
        () => clicks++,
      );
      el = mount();
      return dispose;
    });
    flush();
    click(el!);
    expect(clicks).toBe(0);
    click(other);
    expect(clicks).toBe(1);

    setEnabled(true);
    flush();
    click(el!);
    expect(clicks).toBe(3);
    click(other);
    expect(clicks).toBe(4);

    setEnabled(false);
    flush();
    click(el!);
    expect(clicks).toBe(4);
    dispose();
  });

  test("an accessor returning a new target every time gets one listener", () => {
    const targets: EventTarget[] = [];
    const [query, setQuery] = createSignal("a");
    let calls = 0;
    const dispose = createRoot(dispose => {
      // like `() => matchMedia(query())`
      createEventListener<{ change: Event }>(
        () => {
          query();
          const target = new EventTarget();
          targets.push(target);
          return target;
        },
        "change",
        () => calls++,
      );
      return dispose;
    });
    const changeAll = () => {
      calls = 0;
      targets.forEach(target => target.dispatchEvent(new Event("change")));
      return calls;
    };
    flush();
    expect(changeAll()).toBe(1);
    setQuery("b");
    flush();
    expect(changeAll()).toBe(1);
    dispose();
    expect(changeAll()).toBe(0);
  });
});

test("createEventListenerMap attaches to a variable assigned after setup", () => {
  let el!: HTMLDivElement;
  const events: string[] = [];
  const dispose = createRoot(dispose => {
    createEventListenerMap(() => el, {
      click: () => events.push("click"),
      dblclick: () => events.push("dblclick"),
    });
    el = mount();
    return dispose;
  });
  flush();
  click(el);
  el.dispatchEvent(new MouseEvent("dblclick"));
  expect(events).toEqual(["click", "dblclick"]);
  dispose();
});

// Solid reports an effect that re-runs because of its own write as EFFECT_WRITES_OWN_SOURCE.
// The detectors only run while attribution is enabled.
describe("reactivity diagnostics", () => {
  const feedbackLoops = (scenario: () => void): string[] => {
    const release = attribution.enable();
    const capture = OBSERVE!.diagnostics.capture();
    try {
      scenario();
    } finally {
      release();
    }
    return capture
      .stop()
      .map(event => event.code as string)
      .filter(code => code === "EFFECT_WRITES_OWN_SOURCE" || code === "EFFECT_RELAY_TEAR");
  };

  test("an accessor with a target that never changes", () => {
    const codes = feedbackLoops(() => {
      const [type, setType] = createSignal<"click" | "dblclick">("click");
      const dispose = createRoot(dispose => {
        createEventListener(
          () => window,
          type,
          () => {},
        );
        return dispose;
      });
      flush();
      for (const next of ["dblclick", "click", "dblclick"] as const) {
        setType(next);
        flush();
      }
      dispose();
    });
    expect(codes).toEqual([]);
  });

  test("an accessor with a plain ref and a signal behind it", () => {
    const codes = feedbackLoops(() => {
      let el: HTMLDivElement | undefined;
      const [enabled, setEnabled] = createSignal(true);
      const dispose = createRoot(dispose => {
        createEventListener(
          () => (el && enabled() ? el : []),
          "click",
          () => {},
        );
        el = mount();
        return dispose;
      });
      flush();
      for (const next of [false, true, false, true]) {
        setEnabled(next);
        flush();
      }
      dispose();
    });
    expect(codes).toEqual([]);
  });

  test("createEventListenerMap", () => {
    const codes = feedbackLoops(() => {
      let el!: HTMLDivElement;
      const dispose = createRoot(dispose => {
        createEventListenerMap(() => el, { click: () => {}, dblclick: () => {} });
        el = mount();
        return dispose;
      });
      flush();
      dispose();
    });
    expect(codes).toEqual([]);
  });
});
