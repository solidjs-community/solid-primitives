import { describe, expect, it } from "vitest";
import { flush } from "solid-js";
import { render } from "@solidjs/web";
import { createEventProps } from "../src/index.js";

describe("event-props spread onto an element", () => {
  it("updates the store when a spread handler receives a dispatched event", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    let store!: ReturnType<typeof createEventProps<["click", "keydown", "pointermove"]>>[0];

    const dispose = render(() => {
      const [events, props] = createEventProps("click", "keydown", "pointermove");
      store = events;
      return <div data-testid="target" {...props} />;
    }, container);

    const target = container.querySelector("div")!;
    // no handler leaked into the DOM as an attribute
    expect(target.getAttributeNames().filter(name => name.startsWith("on"))).toEqual([]);

    expect(store.click).toBe(undefined);
    const click = new MouseEvent("click", { bubbles: true });
    target.dispatchEvent(click);
    const keydown = new KeyboardEvent("keydown", { key: "A", bubbles: true });
    target.dispatchEvent(keydown);
    // pointermove is not delegated, so this covers the direct-listener path too
    const pointermove = new Event("pointermove", { bubbles: true });
    target.dispatchEvent(pointermove);
    flush();

    expect(store.click).toBe(click);
    expect(store.keydown).toBe(keydown);
    expect(store.pointermove).toBe(pointermove);

    dispose();
    container.remove();
  });
});
