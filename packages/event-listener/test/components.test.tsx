import { describe, expect, test, vi } from "vitest";
import { createSignal, flush } from "solid-js";
import { render } from "@solidjs/web";
import { DocumentEventListener, WindowEventListener } from "../src/index.js";

describe.each([
  ["WindowEventListener", WindowEventListener, window],
  ["DocumentEventListener", DocumentEventListener, document],
] as const)("%s", (_, Listener, target) => {
  const click = () => target.dispatchEvent(new Event("click"));

  test("attaches a handler during setup and removes it on dispose", () => {
    const handler = vi.fn();
    const dispose = render(() => <Listener onclick={handler} />, document.createElement("div"));
    click();
    expect(handler).toHaveBeenCalledTimes(1);

    dispose();
    click();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  test("follows a reactive handler prop", () => {
    const first = vi.fn();
    const second = vi.fn();
    const [handler, setHandler] = createSignal<VoidFunction | undefined>(undefined);
    const dispose = render(() => <Listener onclick={handler()} />, document.createElement("div"));
    const clickWith = (next: VoidFunction | undefined) => {
      setHandler(() => next);
      flush();
      click();
    };

    clickWith(first);
    expect(first).toHaveBeenCalledTimes(1);

    clickWith(second);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    clickWith(undefined);
    expect(second).toHaveBeenCalledTimes(1);

    clickWith(first);
    dispose();
    click();
    expect(first).toHaveBeenCalledTimes(2);
  });
});
