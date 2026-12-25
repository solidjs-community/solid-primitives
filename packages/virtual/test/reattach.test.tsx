import { afterEach, describe, expect, test, vi } from "vitest";
import { createRoot, createSignal, flush } from "solid-js";
import { render } from "@solidjs/web";

import { createVirtualList, VirtualList } from "../src/index.jsx";

const makeItems = (n: number) => Array.from({ length: n }, (_, i) => i);
const scrollEvent = (el: Element) => ({ ...new Event("scroll"), target: el }) as unknown as Event;
const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  flush();
};

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("virtual list DOM move / re-attach and scroll clamping (#1229)", () => {
  test("VirtualList re-syncs when an ancestor is moved in the document without a scroll event", async () => {
    const app = document.createElement("div");
    const spacer = document.createElement("div");
    const host = document.createElement("div");
    app.append(spacer, host);
    document.body.append(app);

    const dispose = render(
      () => (
        <VirtualList each={makeItems(1000)} rootHeight={300} rowHeight={30}>
          {row => (
            <div class="row" style={{ height: "30px" }}>
              row {row()}
            </div>
          )}
        </VirtualList>
      ),
      host,
    );
    flush();

    const scroller = host.firstElementChild as HTMLElement;
    scroller.scrollTop = 6000;
    scroller.dispatchEvent(new Event("scroll"));
    flush();

    const drawnBefore = [...host.querySelectorAll(".row")].map(el => el.textContent);
    expect(drawnBefore[0]).toBe("row 199");
    expect(drawnBefore.at(-1)).toBe("row 210");

    // Simulate browser behavior: moving an ancestor resets scrollTop to 0 without firing `scroll`.
    scroller.scrollTop = 0;
    app.append(host);
    await flushMicrotasks();

    const drawnAfter = [...host.querySelectorAll(".row")].map(el => el.textContent);
    expect(drawnAfter[0]).toBe("row 0");
    expect(drawnAfter.at(-1)).toBe("row 10");

    dispose();
  });

  test("VirtualList re-syncs across async remove and re-attach into another parent", async () => {
    type ROCallback = (entries: any[]) => void;
    let roCallback: ROCallback | undefined;
    let roDisconnected = false;
    class MockRO {
      constructor(cb: ROCallback) {
        roCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {
        roDisconnected = true;
      }
    }
    vi.stubGlobal("ResizeObserver", MockRO);

    const parentA = document.createElement("div");
    const parentB = document.createElement("div");
    const host = document.createElement("div");
    parentA.append(host);
    document.body.append(parentA, parentB);

    const dispose = render(
      () => (
        <VirtualList each={makeItems(1000)} rootHeight={300} rowHeight={30}>
          {row => <div class="row">row {row()}</div>}
        </VirtualList>
      ),
      host,
    );
    flush();

    const scroller = host.firstElementChild as HTMLElement;
    scroller.scrollTop = 6000;
    scroller.dispatchEvent(new Event("scroll"));
    flush();
    expect(host.querySelector(".row")?.textContent).toBe("row 199");

    // Detach first (browser resets scrollTop to 0).
    scroller.scrollTop = 0;
    host.remove();
    await flushMicrotasks();
    expect(host.querySelector(".row")?.textContent).toBe("row 0");
    expect(roCallback).toBeDefined();

    // Later re-attach under parentB and report layout via ResizeObserver.
    parentB.append(host);
    roCallback!([{ target: scroller, borderBoxSize: [{ blockSize: 300 }], contentRect: {} }]);
    flush();
    expect(roDisconnected).toBe(true);

    // Scroll again under parentB, then move host inside parentB to confirm new ancestors are watched.
    scroller.scrollTop = 6000;
    scroller.dispatchEvent(new Event("scroll"));
    flush();
    expect(host.querySelector(".row")?.textContent).toBe("row 199");

    scroller.scrollTop = 0;
    parentB.append(host);
    await flushMicrotasks();
    expect(host.querySelector(".row")?.textContent).toBe("row 0");

    dispose();
  });

  test("createVirtualList re-syncs after scrollToIndex even before any scroll event", async () => {
    const app = document.createElement("div");
    const host = document.createElement("div");
    const scroller = document.createElement("div");
    host.append(scroller);
    app.append(host);
    document.body.append(app);

    let virtual!: ReturnType<typeof createVirtualList<number[]>>[0];
    let helpers!: ReturnType<typeof createVirtualList<number[]>>[2];
    const dispose = createRoot(d => {
      [virtual, , helpers] = createVirtualList({
        items: makeItems(1000),
        rootHeight: 300,
        rowHeight: 30,
      });
      return d;
    });

    helpers.scrollToIndex(200, scroller);
    flush();
    expect(virtual().firstIndex).toBe(199);

    scroller.scrollTop = 0;
    app.append(host);
    await flushMicrotasks();
    expect(virtual().firstIndex).toBe(0);
    expect(virtual().viewerTop).toBe(0);

    dispose();
  });

  test("preserves scroll position when a DOM move does not reset scrollTop (e.g. moveBefore)", async () => {
    const app = document.createElement("div");
    const host = document.createElement("div");
    const scroller = document.createElement("div");
    host.append(scroller);
    app.append(host);
    document.body.append(app);

    let virtual!: ReturnType<typeof createVirtualList<number[]>>[0];
    let onScroll!: ReturnType<typeof createVirtualList<number[]>>[1];
    const dispose = createRoot(d => {
      [virtual, onScroll] = createVirtualList({
        items: makeItems(1000),
        rootHeight: 300,
        rowHeight: 30,
      });
      return d;
    });

    scroller.scrollTop = 6000;
    onScroll(scrollEvent(scroller));
    flush();
    expect(virtual().firstIndex).toBe(199);

    // Move without resetting scrollTop: offset must stay at 6000.
    app.append(host);
    await flushMicrotasks();
    expect(virtual().firstIndex).toBe(199);

    dispose();
  });

  test("ignores unrelated sibling DOM mutations so hidden containers keep their offset", async () => {
    const app = document.createElement("div");
    const host = document.createElement("div");
    const scroller = document.createElement("div");
    const unrelated = document.createElement("div");
    host.append(scroller);
    app.append(host, unrelated);
    document.body.append(app);

    let virtual!: ReturnType<typeof createVirtualList<number[]>>[0];
    let onScroll!: ReturnType<typeof createVirtualList<number[]>>[1];
    const dispose = createRoot(d => {
      [virtual, onScroll] = createVirtualList({
        items: makeItems(1000),
        rootHeight: 300,
        rowHeight: 30,
      });
      return d;
    });

    scroller.scrollTop = 6000;
    onScroll(scrollEvent(scroller));
    flush();
    expect(virtual().firstIndex).toBe(199);

    // While hidden with display:none, browsers temporarily report scrollTop = 0.
    // An unrelated sibling mutation must NOT read scrollTop and clobber the offset.
    scroller.scrollTop = 0;
    unrelated.remove();
    app.append(document.createElement("span"));
    await flushMicrotasks();
    expect(virtual().firstIndex).toBe(199);

    dispose();
  });

  test("re-syncs when a ShadowRoot host ancestor is moved in the light DOM", async () => {
    const app = document.createElement("div");
    const shadowHost = document.createElement("div");
    const shadow = shadowHost.attachShadow({ mode: "open" });
    const scroller = document.createElement("div");
    shadow.append(scroller);
    app.append(shadowHost);
    document.body.append(app);

    let virtual!: ReturnType<typeof createVirtualList<number[]>>[0];
    let onScroll!: ReturnType<typeof createVirtualList<number[]>>[1];
    const dispose = createRoot(d => {
      [virtual, onScroll] = createVirtualList({
        items: makeItems(1000),
        rootHeight: 300,
        rowHeight: 30,
      });
      return d;
    });

    scroller.scrollTop = 6000;
    onScroll(scrollEvent(scroller));
    flush();
    expect(virtual().firstIndex).toBe(199);

    scroller.scrollTop = 0;
    app.append(shadowHost);
    await flushMicrotasks();
    expect(virtual().firstIndex).toBe(0);

    dispose();
  });

  test("clamps offset when the list shortens past the current scroll position (fixed and variable)", () => {
    for (const rowHeight of [30, (_i: number) => 30]) {
      const [count, setCount] = createSignal(1000);
      const items = () => makeItems(count());
      let virtual!: ReturnType<typeof createVirtualList<number[]>>[0];
      let onScroll!: ReturnType<typeof createVirtualList<number[]>>[1];
      const dispose = createRoot(d => {
        [virtual, onScroll] = createVirtualList({
          items,
          rootHeight: 300,
          rowHeight,
        });
        return d;
      });

      const el = document.createElement("div");
      el.scrollTop = 6000;
      onScroll(scrollEvent(el));
      flush();
      expect(virtual().firstIndex).toBe(199);
      expect(virtual().lastIndex).toBe(210);

      // Shorten to 50 rows (containerHeight = 1500, max scrollTop = 1200) without a scroll event.
      setCount(50);
      flush();
      expect(virtual().containerHeight).toBe(1500);
      expect(virtual().firstIndex).toBe(39);
      expect(virtual().lastIndex).toBe(49);
      expect(virtual().viewerTop).toBe(1170);
      expect(virtual().visibleItems).toEqual([39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49]);

      // Shorten below rootHeight (containerHeight = 150 < 300).
      setCount(5);
      flush();
      expect(virtual().firstIndex).toBe(0);
      expect(virtual().lastIndex).toBe(4);
      expect(virtual().viewerTop).toBe(0);
      expect(virtual().visibleItems).toEqual([0, 1, 2, 3, 4]);

      // Shorten to empty.
      setCount(0);
      flush();
      expect(virtual().firstIndex).toBe(0);
      expect(virtual().lastIndex).toBeUndefined();
      expect(virtual().viewerTop).toBe(0);
      expect(virtual().visibleItems).toEqual([]);

      dispose();
    }
  });

  test("clamps negative scrollTop values (e.g. rubber-band overscroll)", () =>
    createRoot(dispose => {
      const [virtual, onScroll] = createVirtualList({
        items: makeItems(100),
        rootHeight: 300,
        rowHeight: 30,
      });

      const el = document.createElement("div");
      el.scrollTop = -40;
      onScroll(scrollEvent(el));
      flush();
      expect(virtual().firstIndex).toBe(0);
      expect(virtual().viewerTop).toBe(0);
      expect(virtual().visibleItems[0]).toBe(0);

      dispose();
    }));

  test("helpers.syncScroll reads scrollTop on demand with or without an explicit scroller", () =>
    createRoot(dispose => {
      const [virtual, , helpers] = createVirtualList({
        items: makeItems(1000),
        rootHeight: 300,
        rowHeight: 30,
      });

      // Safe no-op before any scroller is known.
      helpers.syncScroll();
      helpers.syncScroll(null);
      flush();
      expect(virtual().firstIndex).toBe(0);

      const el = document.createElement("div");
      el.scrollTop = 6000;
      helpers.syncScroll(el);
      flush();
      expect(virtual().firstIndex).toBe(199);

      // Uses remembered scroller when called without arguments.
      el.scrollTop = 900;
      helpers.syncScroll();
      flush();
      expect(virtual().firstIndex).toBe(29);

      dispose();
    }));

  test("cleans up observers and pending frames on disposal", async () => {
    const app = document.createElement("div");
    const host = document.createElement("div");
    const scroller = document.createElement("div");
    host.append(scroller);
    app.append(host);
    document.body.append(app);

    let virtual!: ReturnType<typeof createVirtualList<number[]>>[0];
    let onScroll!: ReturnType<typeof createVirtualList<number[]>>[1];
    const dispose = createRoot(d => {
      [virtual, onScroll] = createVirtualList({
        items: makeItems(1000),
        rootHeight: 300,
        rowHeight: 30,
      });
      return d;
    });

    scroller.scrollTop = 6000;
    onScroll(scrollEvent(scroller));
    flush();
    expect(virtual().firstIndex).toBe(199);

    dispose();

    scroller.scrollTop = 0;
    app.append(host);
    await flushMicrotasks();
    // Disposed owner should no longer react to mutations.
    expect(virtual().firstIndex).toBe(199);
  });

  test("scrollToIndex on a detached scroller arms reconnect observer and resyncs upon attachment", async () => {
    type ROCallback = (entries: any[]) => void;
    let roCallback: ROCallback | undefined;
    let roCount = 0;
    let roDisconnected = false;
    class MockRO {
      constructor(cb: ROCallback) {
        roCount++;
        roCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {
        roDisconnected = true;
      }
    }
    vi.stubGlobal("ResizeObserver", MockRO);

    const app = document.createElement("div");
    const host = document.createElement("div");
    const scroller = document.createElement("div");
    host.append(scroller);
    document.body.append(app);

    let virtual!: ReturnType<typeof createVirtualList<number[]>>[0];
    let helpers!: ReturnType<typeof createVirtualList<number[]>>[2];
    const dispose = createRoot(d => {
      [virtual, , helpers] = createVirtualList({
        items: makeItems(1000),
        rootHeight: 300,
        rowHeight: 30,
      });
      return d;
    });

    // Detached element: scrollToIndex sets offset to 6000 and arms the reconnect observer once.
    helpers.scrollToIndex(200, scroller);
    helpers.scrollToIndex(200, scroller);
    flush();
    expect(virtual().firstIndex).toBe(199);
    expect(roCount).toBe(1);

    // Attach to DOM where browser keeps scrollTop at 0 (no scroll event fired).
    scroller.scrollTop = 0;
    app.append(host);
    roCallback!([{ target: scroller, borderBoxSize: [{ blockSize: 300 }], contentRect: {} }]);
    flush();

    expect(roDisconnected).toBe(true);
    expect(virtual().firstIndex).toBe(0);
    expect(virtual().viewerTop).toBe(0);

    // Subsequent moves under `app` are also watched.
    helpers.scrollToIndex(200, scroller);
    flush();
    expect(virtual().firstIndex).toBe(199);
    scroller.scrollTop = 0;
    app.append(host);
    await flushMicrotasks();
    expect(virtual().firstIndex).toBe(0);

    dispose();
  });

  test("shrinking and regrowing the list syncs stored offset to the browser's clamped scrollTop", () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    const host = document.createElement("div");
    const scroller = document.createElement("div");
    scroller.getBoundingClientRect = () => ({ height: 300 }) as DOMRect;
    host.append(scroller);
    document.body.append(host);

    const [count, setCount] = createSignal(1000);
    const items = () => makeItems(count());
    let virtual!: ReturnType<typeof createVirtualList<number[]>>[0];
    let onScroll!: ReturnType<typeof createVirtualList<number[]>>[1];
    const dispose = createRoot(d => {
      [virtual, onScroll] = createVirtualList({
        items,
        rootHeight: 300,
        rowHeight: 30,
      });
      return d;
    });

    scroller.scrollTop = 6000;
    onScroll(scrollEvent(scroller));
    flush();
    expect(virtual().firstIndex).toBe(199);

    // Browser clamps scrollTop to 1200 after shrink without firing `scroll`.
    setCount(50);
    flush();
    expect(virtual().firstIndex).toBe(39);

    scroller.scrollTop = 1200;
    expect(callbacks.length).toBeGreaterThan(0);
    callbacks.at(-1)!(16);
    flush();

    // Growing back should remain at 1200 (row 39), not jump back to stale 6000.
    setCount(1000);
    flush();
    expect(virtual().firstIndex).toBe(39);
    expect(virtual().viewerTop).toBe(1170);

    dispose();
  });
});
