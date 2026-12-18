import { describe, expect, it } from "vitest";
import { renderToString } from "@solidjs/web";
import { createEventProps } from "../src/index.js";

describe("event-props (server)", () => {
  it("createEventProps returns a store and event props", () => {
    const [store, props] = createEventProps("click", "mousemove");
    expect(typeof props.onClick).toBe("function");
    expect(typeof props.onMousemove).toBe("function");
    expect(store.click).toBe(undefined);
    expect(store.mousemove).toBe(undefined);
  });

  it("does not serialize handlers into the server HTML when spread", () => {
    const html = renderToString(() => {
      const [events, props] = createEventProps("click", "mousedown");
      return <b {...props}>{String(events.click)}</b>;
    });
    expect(html).not.toMatch(/\son[a-z]+=/i);
    expect(html).not.toContain("=>");
    expect(html).toContain(">undefined</b>");
  });
});
