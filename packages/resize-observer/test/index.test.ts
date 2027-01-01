import { describe, test, expect, afterAll } from "vitest";
import { createRoot, createSignal, createStore, flush, onSettled } from "solid-js";
import {
  SizeWithClient,
  createElementSize,
  createResizeObserver,
  getElementSize,
  getWindowSize,
} from "../src/index.js";

declare global {
  interface HTMLElement {
    __mock_size?: SizeWithClient;
  }
}

const real_getBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
// Normally inherited from Element.prototype; remember that so afterAll removes the override
// instead of leaving an own copy on HTMLElement.prototype (which would hide later spies on
// Element.prototype from every other test file in the worker).
const ownGetBoundingClientRect = Object.prototype.hasOwnProperty.call(
  HTMLElement.prototype,
  "getBoundingClientRect",
);
HTMLElement.prototype.getBoundingClientRect = function (this) {
  return { ...real_getBoundingClientRect.call(this), ...this.__mock_size };
};

const real_clientWidth = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!;
const real_clientHeight = Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight")!;
Object.defineProperty(Element.prototype, "clientWidth", {
  configurable: true,
  get(this: HTMLElement) {
    return this.__mock_size?.clientWidth ?? real_clientWidth.get!.call(this);
  },
});
Object.defineProperty(Element.prototype, "clientHeight", {
  configurable: true,
  get(this: HTMLElement) {
    return this.__mock_size?.clientHeight ?? real_clientHeight.get!.call(this);
  },
});

afterAll(() => {
  if (ownGetBoundingClientRect)
    HTMLElement.prototype.getBoundingClientRect = real_getBoundingClientRect;
  else delete (HTMLElement.prototype as any).getBoundingClientRect;
  Object.defineProperty(Element.prototype, "clientWidth", real_clientWidth);
  Object.defineProperty(Element.prototype, "clientHeight", real_clientHeight);
});

let _targets: Set<Element>;
let disconnect_count = 0;
let _observe_calls: Element[] = [];
let _callback: ResizeObserverCallback;
class TestResizeObserver {
  _targets: Set<Element>;
  constructor(callback: ResizeObserverCallback) {
    this._targets = _targets;
    _callback = callback;
  }
  observe(target: Element): void {
    this._targets.add(target);
    _observe_calls.push(target);
  }
  unobserve(target: Element): void {
    this._targets.delete(target);
  }
  disconnect() {
    this._targets.clear();
    disconnect_count++;
  }
}
global.ResizeObserver = TestResizeObserver;

describe("createResizeObserver", () => {
  const div1 = document.createElement("div");
  const div2 = document.createElement("div");
  const div3 = document.createElement("div");

  test("disposes on cleanup", () =>
    createRoot(dispose => {
      _targets = new Set<Element>();
      createResizeObserver(div1, () => {});
      expect(disconnect_count).toBe(0);
      dispose();
      expect(disconnect_count).toBe(1);
    }));

  test("adds initial target", () => {
    const targets = (_targets = new Set<Element>());
    const dispose = createRoot(dispose => {
      createResizeObserver(div1, () => {});
      return dispose;
    });
    flush();

    expect(targets.size).toBe(1);
    expect(targets.has(div1)).toBeTruthy();
    dispose();
    expect(targets.size).toBe(0);
  });

  test("adds initial targets", () => {
    const targets = (_targets = new Set<Element>());
    const dispose = createRoot(dispose => {
      createResizeObserver([div1, div2], () => {});
      return dispose;
    });
    flush();
    expect(targets.size).toBe(2);
    expect(targets.has(div1)).toBeTruthy();
    expect(targets.has(div2)).toBeTruthy();
    dispose();
    expect(targets.size).toBe(0);
  });

  test("observes signal targets", () => {
    const targets = (_targets = new Set<Element>());
    const { dispose, setRefs } = createRoot(dispose => {
      const [refs, setRefs] = createSignal([div1]);
      createResizeObserver(refs, () => {});
      expect(targets.size, "targets shouldn't be connected synchronously").toBe(0);
      return { dispose, setRefs };
    });
    flush();

    expect(targets.size).toBe(1);
    expect(targets.has(div1)).toBeTruthy();

    setRefs([div2, div3]);
    flush();
    expect(targets.size).toBe(2);
    expect(targets.has(div1)).toBeFalsy();
    expect(targets.has(div2)).toBeTruthy();
    expect(targets.has(div3)).toBeTruthy();

    dispose();
  });

  test("observes store top-level targets", () => {
    const targets = (_targets = new Set<Element>());
    const { dispose, setRefs } = createRoot(dispose => {
      const [refs, setRefs] = createStore([div1]);
      createResizeObserver(refs, () => {});
      expect(targets.size, "targets shouldn't be connected synchronously").toBe(0);
      return { dispose, setRefs };
    });
    flush();

    expect(targets.size).toBe(1);
    expect(targets.has(div1)).toBeTruthy();

    setRefs(() => [div2, div3]);
    flush();
    expect(targets.size).toBe(2);
    expect(targets.has(div1)).toBeFalsy();
    expect(targets.has(div2)).toBeTruthy();
    expect(targets.has(div3)).toBeTruthy();

    dispose();
  });

  test("observes added targets", () => {
    const targets = (_targets = new Set<Element>());
    const { dispose, setRefs } = createRoot(dispose => {
      const [refs, setRefs] = createSignal([div1]);
      createResizeObserver(refs, () => {});
      return { dispose, setRefs };
    });
    flush();
    expect(targets.size).toBe(1);
    expect(targets.has(div1)).toBeTruthy();

    setRefs([div1, div2]);
    flush();
    expect(targets.size).toBe(2);
    expect(targets.has(div1)).toBeTruthy();
    expect(targets.has(div2)).toBeTruthy();

    setRefs([div1, div2, div3]);
    flush();
    expect(targets.size).toBe(3);
    expect(targets.has(div1)).toBeTruthy();
    expect(targets.has(div2)).toBeTruthy();
    expect(targets.has(div3)).toBeTruthy();

    dispose();
  });

  test("unobserves removed targets", () => {
    const targets = (_targets = new Set<Element>());
    const { dispose, setRefs } = createRoot(dispose => {
      const [refs, setRefs] = createSignal([div1, div2, div3]);
      createResizeObserver(refs, () => {});
      return { dispose, setRefs };
    });
    flush();
    expect(targets.size).toBe(3);

    setRefs([div1]);
    flush();
    expect(targets.size).toBe(1);
    expect(targets.has(div1)).toBeTruthy();
    expect(targets.has(div2)).toBeFalsy();
    expect(targets.has(div3)).toBeFalsy();

    setRefs([]);
    flush();
    expect(targets.size).toBe(0);

    dispose();
  });

  test("reports a target again when it is observed again", () => {
    _targets = new Set<Element>();
    const widths: number[] = [];
    const { dispose, setRef } = createRoot(dispose => {
      const [ref, setRef] = createSignal(div1);
      createResizeObserver(ref, ({ width }) => widths.push(width));
      return { dispose, setRef };
    });
    // a browser delivers an entry when it starts to observe an element, and on each change
    const deliver = (target: Element, width: number) =>
      _callback([{ target, contentRect: { width, height: 20 } } as any], {} as ResizeObserver);

    flush();
    deliver(div1, 80);
    setRef(div2);
    flush();
    deliver(div2, 140);
    setRef(div1);
    flush();
    deliver(div1, 80);
    expect(widths).toEqual([80, 140, 80]);

    // still observed and the rounded size is the same
    deliver(div1, 80.2);
    expect(widths).toEqual([80, 140, 80]);

    dispose();
  });

  test("a target that is listed twice stays observed and is not reported again", () => {
    _targets = new Set<Element>();
    const widths: number[] = [];
    const { dispose, setRefs } = createRoot(dispose => {
      const [refs, setRefs] = createSignal([div1]);
      createResizeObserver(refs, ({ width }) => widths.push(width));
      return { dispose, setRefs };
    });
    const deliver = () =>
      _callback(
        [{ target: div1, contentRect: { width: 80, height: 20 } } as any],
        {} as ResizeObserver,
      );

    flush();
    deliver();
    setRefs([div1, div1]);
    flush();
    deliver();
    expect(widths).toEqual([80]);

    setRefs([div1]);
    flush();
    expect(_targets.has(div1)).toBe(true);

    dispose();
  });

  test("observe is called only once per node", () => {
    _targets = new Set<Element>();
    _observe_calls = [];
    const { dispose, setRefs } = createRoot(dispose => {
      const [refs, setRefs] = createSignal([div1, div2]);
      createResizeObserver(refs, () => {});
      return { dispose, setRefs };
    });
    flush();
    expect(_observe_calls.length).toBe(2);
    expect(_observe_calls.filter(t => t === div1).length).toBe(1);
    expect(_observe_calls.filter(t => t === div2).length).toBe(1);

    _observe_calls = [];
    setRefs([div1, div3]);
    flush();
    expect(_observe_calls.length).toBe(1);
    expect(_observe_calls.filter(t => t === div3).length).toBe(1);

    dispose();
  });
});

describe("getWindowSize", () => {
  test("returns window size", () => {
    // values predefined by jsdom
    expect(getWindowSize()).toEqual({ width: 1024, height: 768 });
  });
});

describe("getElementSize", () => {
  test("returns window size", () => {
    expect(getElementSize(document.createElement("div"))).toEqual({
      width: 0,
      height: 0,
      clientWidth: 0,
      clientHeight: 0,
    });
    expect(getElementSize(undefined)).toEqual({
      width: null,
      height: null,
      clientWidth: null,
      clientHeight: null,
    });
  });
});

describe("createElementSize", () => {
  const div = document.createElement("div");
  div.__mock_size = { width: 100, height: 200, clientWidth: 90, clientHeight: 190 };

  test("tracks replacement and missing targets and disconnects on disposal", () => {
    _targets = new Set<Element>();
    const next = document.createElement("div");
    next.__mock_size = { width: 300, height: 400, clientWidth: 290, clientHeight: 390 };
    const before = disconnect_count;
    const { size, setTarget, dispose } = createRoot(dispose => {
      const [target, setTarget] = createSignal<Element | null>(div);
      return { size: createElementSize(target), setTarget, dispose };
    });
    flush();
    expect(size).toEqual(div.__mock_size);
    expect(_targets.size).toBe(1);
    expect(_targets.values().next().value).toBe(div);
    setTarget(next);
    flush();
    expect(size).toEqual(next.__mock_size);
    expect(_targets.size).toBe(1);
    expect(_targets.values().next().value).toBe(next);
    setTarget(null);
    flush();
    expect(size).toEqual({ width: null, height: null, clientWidth: null, clientHeight: null });
    expect(_targets.size).toBe(0);
    setTarget(div);
    flush();
    expect(_targets.size).toBe(1);
    expect(_targets.values().next().value).toBe(div);
    dispose();
    expect(_targets.size).toBe(0);
    expect(disconnect_count).toBe(before + 1);
  });

  test("will return element size immediately", () => {
    createRoot(dispose => {
      const { width, height, clientWidth, clientHeight } = createElementSize(div);
      expect(width).toBe(100);
      expect(height).toBe(200);
      expect(clientWidth).toBe(90);
      expect(clientHeight).toBe(190);
      dispose();
    });
  });

  test("will get signal size on mount", () => {
    createRoot(dispose => {
      const size = createElementSize(() => div);
      expect(size.width).toBe(null);
      expect(size.height).toBe(null);
      expect(size.clientWidth).toBe(null);
      expect(size.clientHeight).toBe(null);

      onSettled(() => {
        expect(size.width).toBe(100);
        expect(size.height).toBe(200);
        expect(size.clientWidth).toBe(90);
        expect(size.clientHeight).toBe(190);
        dispose();
      });
    });
  });
});
