import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderHydrationRoundTrip,
  type HydrationRoundTripResult,
} from "../../../scripts/test-utils/hydration-harness.ts";
import { stubAnimationFrames } from "../../../scripts/test-utils/animation-frames.ts";

describe("resize-observer hydration", () => {
  let result: HydrationRoundTripResult | undefined;
  const targets = new Set<Element>();
  const disconnect = vi.fn(() => targets.clear());
  let roCallback: ((entries: { target: Element }[]) => void) | undefined;

  beforeEach(() => {
    targets.clear();
    disconnect.mockClear();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: (entries: { target: Element }[]) => void) {
          roCallback = cb;
        }
        observe(target: Element) {
          targets.add(target);
        }
        unobserve(target: Element) {
          targets.delete(target);
        }
        disconnect = disconnect;
      },
    );
  });

  afterEach(() => {
    result?.cleanup();
    result = undefined;
    vi.unstubAllGlobals();
  });

  it("hydrates resize primitives and their following sibling", async () => {
    const frames = stubAnimationFrames();
    result = await renderHydrationRoundTrip(
      `
import { createResizeObserver, createWindowSize } from "@solid-primitives/resize-observer";
export default function App() {
  createResizeObserver([], () => {});
  const size = createWindowSize();
  return <><div>{size.width}</div><p ref={el => { el.dataset.bound = "yes"; }}>after resize</p></>;
}
`,
      import.meta.dirname,
    );
    expect(result.consoleMessages).toEqual([]);
    expect(result.container.querySelector("p")).toBe(result.serverNodes[1]);
    expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");
    // The window is read in the frame after hydration, not inside hydrate().
    expect(result.container.querySelector("div")?.textContent).toBe("0");
    await frames.flush();
    expect(result.container.querySelector("div")?.textContent).toBe(String(window.innerWidth));
  });

  it("hydrates createVisualViewport and reads it after hydration", async () => {
    const frames = stubAnimationFrames();
    const reads: string[] = [];
    const viewport = new EventTarget() as any;
    const values = {
      width: 300,
      height: 200,
      offsetTop: 0,
      offsetLeft: 0,
      pageTop: 0,
      pageLeft: 0,
      scale: 2,
    };
    for (const [key, value] of Object.entries(values))
      Object.defineProperty(viewport, key, { get: () => (reads.push(key), value) });
    vi.stubGlobal("visualViewport", viewport);
    result = await renderHydrationRoundTrip(
      `
import { createVisualViewport } from "@solid-primitives/resize-observer";
export default function App() {
  const vv = createVisualViewport();
  return <><div>{vv.scale}</div><p ref={el => { el.dataset.bound = "yes"; }}>after viewport</p></>;
}
`,
      import.meta.dirname,
    );
    expect(result.consoleMessages).toEqual([]);
    expect(result.container.querySelector("p")).toBe(result.serverNodes[1]);
    expect(result.container.querySelector("p")?.dataset.bound).toBe("yes");
    // Nothing read inside hydrate(); the server fallback (scale 1) is still shown.
    expect(reads).toEqual([]);
    expect(result.container.querySelector("div")?.textContent).toBe("1");

    await frames.flush();
    expect(reads.length).toBeGreaterThan(0);
    expect(result.container.querySelector("div")?.textContent).toBe("2");
  });

  it.each(["accessor", "element"])(
    "hydrates the %s target without replacing server nodes",
    async path => {
      // #1175: measuring during hydrate()'s synchronous flush forces a style/layout flush.
      const frames = stubAnimationFrames();
      const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
      result = await renderHydrationRoundTrip(
        `
import { createSignal } from "solid-js";
import { isServer } from "@solidjs/web";
import { createElementSize } from "@solid-primitives/resize-observer";

export default function App() {
  const [target, setTarget] = createSignal<HTMLDivElement>();
  if (!isServer) (globalThis as any).__setTarget = setTarget;
  const size = createElementSize(${path === "accessor" ? "target" : 'isServer ? undefined as any : document.getElementById("measured")!'});
  return <><div id="measured" ref={setTarget}>Width: </div><span>{size.width ?? "waiting"}</span><p>after size</p></>;
}
`,
        import.meta.dirname,
      );
      expect(result.html).toContain("waiting");
      expect(result.consoleMessages).toEqual([]);
      expect(result.container.childNodes).toHaveLength(result.serverNodes.length);
      result.serverNodes.forEach((node, index) => {
        expect(result!.container.childNodes[index]).toBe(node);
        expect(node.parentNode).toBe(result!.container);
      });
      expect(result.container.querySelectorAll("#measured")).toHaveLength(1);
      expect(targets.size).toBe(1);
      expect(targets.values().next().value).toBe(result.container.querySelector("#measured"));
      expect(result.container.querySelector("p")?.textContent).toBe("after size");
      expect(rect).not.toHaveBeenCalled();
      expect(result.container.querySelector("span")?.textContent).toBe("waiting");

      // The initial size arrives with the ResizeObserver's first delivery instead.
      roCallback!([{ target: result.container.querySelector("#measured")! }]);
      await Promise.resolve();
      expect(rect).toHaveBeenCalled();
      expect(result.container.querySelector("span")?.textContent).toBe("0");

      if (path === "accessor") {
        // Only applies before the next frame skip the measurement; later target changes
        // still measure synchronously, like a client-only render.
        await frames.flush();
        rect.mockClear();
        const next = document.createElement("div");
        result.container.appendChild(next);
        (globalThis as any).__setTarget(next);
        flush();
        expect(rect).toHaveBeenCalledOnce();
        expect(rect.mock.contexts[0]).toBe(next);
        expect(targets.has(next)).toBe(true);
      }
      delete (globalThis as any).__setTarget;
      rect.mockRestore();
      result.cleanup();
      result = undefined;
      expect(targets.size).toBe(0);
      expect(disconnect).toHaveBeenCalledOnce();
    },
  );

  it("measures a target first assigned after hydration synchronously", async () => {
    const frames = stubAnimationFrames();
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
    result = await renderHydrationRoundTrip(
      `
import { createSignal } from "solid-js";
import { isServer } from "@solidjs/web";
import { createElementSize } from "@solid-primitives/resize-observer";

export default function App() {
  const [target, setTarget] = createSignal<HTMLDivElement | false>(false);
  if (!isServer) (globalThis as any).__setTarget = setTarget;
  const size = createElementSize(target);
  return <span>{size.width ?? "waiting"}</span>;
}
`,
      import.meta.dirname,
    );
    expect(result.consoleMessages).toEqual([]);
    expect(rect).not.toHaveBeenCalled();
    expect(targets.size).toBe(0);

    // The hydration-time apply saw a disabled target; enabling one after the hydration
    // frame must not inherit the hydration skip.
    await frames.flush();
    const el = document.createElement("div");
    result.container.appendChild(el);
    (globalThis as any).__setTarget(el);
    flush();
    expect(rect).toHaveBeenCalledOnce();
    expect(rect.mock.contexts[0]).toBe(el);
    expect(targets.has(el)).toBe(true);
    delete (globalThis as any).__setTarget;
    rect.mockRestore();
  });
});
