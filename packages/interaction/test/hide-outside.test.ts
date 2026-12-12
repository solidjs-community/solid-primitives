import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRoot, createSignal, flush } from "solid-js";
import { ariaHideOutside, createHideOutside } from "../src/index.js";

describe("ariaHideOutside", () => {
  let container: HTMLDivElement;
  let target: HTMLDivElement;
  let sibling: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    target = document.createElement("div");
    sibling = document.createElement("div");
    container.appendChild(target);
    container.appendChild(sibling);
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.removeChild(container);
  });

  it("sets aria-hidden on elements outside the target", () => {
    const cleanup = ariaHideOutside([target]);
    expect(sibling.getAttribute("aria-hidden")).toBe("true");
    cleanup();
  });

  it("does not hide the target element itself", () => {
    const cleanup = ariaHideOutside([target]);
    expect(target.getAttribute("aria-hidden")).toBeNull();
    cleanup();
  });

  it("does not hide ancestors of the target", () => {
    const cleanup = ariaHideOutside([target]);
    expect(container.getAttribute("aria-hidden")).toBeNull();
    cleanup();
  });

  it("removes aria-hidden from all managed elements on cleanup", () => {
    const cleanup = ariaHideOutside([target]);
    expect(sibling.getAttribute("aria-hidden")).toBe("true");
    cleanup();
    expect(sibling.getAttribute("aria-hidden")).toBeNull();
  });

  it("handles multiple targets — keeps all of them visible", () => {
    const extra = document.createElement("div");
    container.appendChild(extra);

    const cleanup = ariaHideOutside([target, extra]);
    expect(sibling.getAttribute("aria-hidden")).toBe("true");
    expect(target.getAttribute("aria-hidden")).toBeNull();
    expect(extra.getAttribute("aria-hidden")).toBeNull();
    cleanup();
  });

  it("limits hiding to the custom root subtree", () => {
    const outside = document.createElement("div");
    document.body.appendChild(outside);

    const cleanup = ariaHideOutside([target], container);
    expect(sibling.getAttribute("aria-hidden")).toBe("true");
    expect(outside.getAttribute("aria-hidden")).toBeNull();

    cleanup();
    document.body.removeChild(outside);
  });

  it("hides newly inserted elements via MutationObserver", async () => {
    const cleanup = ariaHideOutside([target]);
    const newEl = document.createElement("span");
    container.appendChild(newEl);
    await new Promise<void>(r => setTimeout(r, 0));
    expect(newEl.getAttribute("aria-hidden")).toBe("true");
    cleanup();
  });

  it("never hides elements matching alwaysVisibleSelector", () => {
    sibling.setAttribute("aria-live", "polite");
    const cleanup = ariaHideOutside([target], document.body, "[aria-live]");
    expect(sibling.getAttribute("aria-hidden")).toBeNull();
    cleanup();
    sibling.removeAttribute("aria-live");
  });

  it("ref-counts nested calls — inner cleanup does not reveal hidden nodes", () => {
    const cleanup1 = ariaHideOutside([target]);
    const cleanup2 = ariaHideOutside([target]);

    expect(sibling.getAttribute("aria-hidden")).toBe("true");

    cleanup2(); // inner done — outer still holds the ref
    expect(sibling.getAttribute("aria-hidden")).toBe("true");

    cleanup1(); // outer done — now it can be revealed
    expect(sibling.getAttribute("aria-hidden")).toBeNull();
  });

  it("does not manage pre-existing aria-hidden elements", () => {
    sibling.setAttribute("aria-hidden", "true");

    const cleanup = ariaHideOutside([target]);
    cleanup();

    // Pre-existing attribute was not managed; cleanup must not remove it.
    expect(sibling.getAttribute("aria-hidden")).toBe("true");
    sibling.removeAttribute("aria-hidden");
  });

  it("does not set inert by default", () => {
    const cleanup = ariaHideOutside([target]);
    expect(sibling.inert).toBeFalsy();
    cleanup();
  });

  it("sets inert on hidden elements when inert=true", () => {
    const cleanup = ariaHideOutside([target], document.body, undefined, true);
    expect(sibling.inert).toBe(true);
    expect(sibling.getAttribute("aria-hidden")).toBe("true");
    cleanup();
    expect(sibling.inert).toBeFalsy();
  });

  it("ref-counts inert across nested calls", () => {
    const cleanup1 = ariaHideOutside([target], document.body, undefined, true);
    const cleanup2 = ariaHideOutside([target], document.body, undefined, true);

    expect(sibling.inert).toBe(true);
    cleanup2();
    expect(sibling.inert).toBe(true); // outer still holds the ref
    cleanup1();
    expect(sibling.inert).toBeFalsy();
  });

  it("does not manage pre-existing inert elements", () => {
    sibling.inert = true;

    const cleanup = ariaHideOutside([target], document.body, undefined, true);
    cleanup();

    expect(sibling.inert).toBe(true);
    sibling.inert = false;
  });

  it("does not set inert on a node left alone due to pre-existing aria-hidden", () => {
    // Regression test: a node with an author-set aria-hidden is left untouched by the
    // aria-hidden ref-counting (see "does not manage pre-existing aria-hidden elements" above).
    // inert=true must respect that same "not ours to manage" boundary — it must not be applied
    // to this node just because inert=true was requested for the call as a whole.
    sibling.setAttribute("aria-hidden", "true");

    const cleanup = ariaHideOutside([target], document.body, undefined, true);
    expect(sibling.inert).toBeFalsy();
    cleanup();
    expect(sibling.inert).toBeFalsy();
    expect(sibling.getAttribute("aria-hidden")).toBe("true"); // still untouched

    sibling.removeAttribute("aria-hidden");
  });

  describe("Shadow DOM", () => {
    // A target rendered inside a shadow root is not a DOM descendant of its host's ancestors:
    // `body.contains(target)` is `false`. Without composed containment the walk finds no target
    // under `root`, hides `root` itself, and the target goes with it.
    let host: HTMLDivElement;
    let shadowTarget: HTMLDivElement;
    let outside: HTMLDivElement;

    beforeEach(() => {
      host = document.createElement("div");
      shadowTarget = document.createElement("div");
      outside = document.createElement("div");
      host.attachShadow({ mode: "open" }).appendChild(shadowTarget);
      document.body.append(host, outside);
    });

    afterEach(() => {
      host.remove();
      outside.remove();
    });

    it("keeps the root and the host visible when the target is in a shadow root", () => {
      const cleanup = ariaHideOutside([shadowTarget]);

      expect(document.body.getAttribute("aria-hidden")).toBeNull();
      expect(host.getAttribute("aria-hidden")).toBeNull();
      expect(shadowTarget.getAttribute("aria-hidden")).toBeNull();
      cleanup();
    });

    it("still hides light DOM content outside the host", () => {
      const cleanup = ariaHideOutside([shadowTarget]);

      // `container` holds no target, so it is hidden as a whole.
      expect(outside.getAttribute("aria-hidden")).toBe("true");
      expect(container.getAttribute("aria-hidden")).toBe("true");
      cleanup();
      expect(outside.getAttribute("aria-hidden")).toBeNull();
      expect(container.getAttribute("aria-hidden")).toBeNull();
    });

    it("keeps every host visible when the target is in a nested shadow root", () => {
      const inner = document.createElement("div");
      const nestedTarget = document.createElement("div");
      inner.attachShadow({ mode: "open" }).appendChild(nestedTarget);
      host.shadowRoot!.appendChild(inner);

      const cleanup = ariaHideOutside([nestedTarget]);

      expect(document.body.getAttribute("aria-hidden")).toBeNull();
      expect(host.getAttribute("aria-hidden")).toBeNull();
      expect(outside.getAttribute("aria-hidden")).toBe("true");
      cleanup();
    });

    it("keeps the host's light DOM ancestors visible", () => {
      const wrapper = document.createElement("div");
      const wrapperSibling = document.createElement("div");
      wrapper.append(host, wrapperSibling);
      document.body.appendChild(wrapper);

      const cleanup = ariaHideOutside([shadowTarget]);

      expect(wrapper.getAttribute("aria-hidden")).toBeNull();
      expect(host.getAttribute("aria-hidden")).toBeNull();
      expect(wrapperSibling.getAttribute("aria-hidden")).toBe("true");
      cleanup();
      wrapper.remove();
    });

    it("hides light DOM content added later, while the host stays visible", async () => {
      const cleanup = ariaHideOutside([shadowTarget]);

      const late = document.createElement("div");
      document.body.appendChild(late);
      await Promise.resolve();

      expect(late.getAttribute("aria-hidden")).toBe("true");
      expect(host.getAttribute("aria-hidden")).toBeNull();
      expect(document.body.getAttribute("aria-hidden")).toBeNull();
      cleanup();
      late.remove();
    });

    describe("slotted content", () => {
      // `<host>#shadow-root<div role="dialog"><slot/></div></host>` with light DOM children:
      // the children are rendered inside the dialog, so they must stay visible.
      let dialog: HTMLDivElement;

      beforeEach(() => {
        dialog = document.createElement("div");
        host.shadowRoot!.appendChild(dialog);
      });

      it("keeps light DOM content slotted into the target visible", () => {
        dialog.appendChild(document.createElement("slot"));
        const content = document.createElement("p");
        host.appendChild(content);

        const cleanup = ariaHideOutside([dialog]);

        expect(content.getAttribute("aria-hidden")).toBeNull();
        expect(host.getAttribute("aria-hidden")).toBeNull();
        expect(outside.getAttribute("aria-hidden")).toBe("true");
        cleanup();
      });

      it("keeps slotted content added later visible", async () => {
        dialog.appendChild(document.createElement("slot"));
        const cleanup = ariaHideOutside([dialog]);

        const late = document.createElement("p");
        host.appendChild(late);
        await Promise.resolve();

        expect(late.getAttribute("aria-hidden")).toBeNull();
        cleanup();
      });

      it("hides light DOM children that no slot in the target renders", () => {
        const slot = document.createElement("slot");
        slot.name = "body";
        dialog.appendChild(slot);
        const assigned = document.createElement("p");
        assigned.slot = "body";
        const unassigned = document.createElement("p");
        unassigned.slot = "other";
        host.append(assigned, unassigned);

        const cleanup = ariaHideOutside([dialog]);

        expect(assigned.getAttribute("aria-hidden")).toBeNull();
        expect(unassigned.getAttribute("aria-hidden")).toBe("true");
        cleanup();
        expect(unassigned.getAttribute("aria-hidden")).toBeNull();
      });

      it("follows slots forwarded through a nested closed shadow root", () => {
        // host#shadow: <inner><slot/></inner>; inner#shadow (closed): <target><slot/></target>
        const inner = document.createElement("div");
        inner.appendChild(document.createElement("slot"));
        dialog.appendChild(inner);
        const target = document.createElement("div");
        target.appendChild(document.createElement("slot"));
        inner.attachShadow({ mode: "closed" }).appendChild(target);
        const content = document.createElement("p");
        host.appendChild(content);

        const cleanup = ariaHideOutside([target]);

        expect(content.getAttribute("aria-hidden")).toBeNull();
        expect(host.getAttribute("aria-hidden")).toBeNull();
        expect(document.body.getAttribute("aria-hidden")).toBeNull();
        cleanup();
      });
    });
  });
});

describe("createHideOutside", () => {
  let container: HTMLDivElement;
  let target: HTMLDivElement;
  let sibling: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    target = document.createElement("div");
    sibling = document.createElement("div");
    container.appendChild(target);
    container.appendChild(sibling);
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.removeChild(container);
  });

  it("hides elements outside targets on mount", () => {
    const dispose = createRoot(d => {
      createHideOutside({ targets: [target] });
      return d;
    });
    flush();
    expect(sibling.getAttribute("aria-hidden")).toBe("true");
    dispose();
  });

  it("removes aria-hidden when the reactive scope is disposed", () => {
    const dispose = createRoot(d => {
      createHideOutside({ targets: [target] });
      return d;
    });
    flush();
    expect(sibling.getAttribute("aria-hidden")).toBe("true");
    dispose();
    expect(sibling.getAttribute("aria-hidden")).toBeNull();
  });

  it("does nothing when disabled is true", () => {
    const dispose = createRoot(d => {
      createHideOutside({ targets: [target], disabled: true });
      return d;
    });
    flush();
    expect(sibling.getAttribute("aria-hidden")).toBeNull();
    dispose();
  });

  it("does nothing when disabled accessor returns true", () => {
    const dispose = createRoot(d => {
      createHideOutside({ targets: [target], disabled: () => true });
      return d;
    });
    flush();
    expect(sibling.getAttribute("aria-hidden")).toBeNull();
    dispose();
  });

  it("starts hiding when disabled changes from true to false", () => {
    const [disabled, setDisabled] = createSignal(true);
    const dispose = createRoot(d => {
      createHideOutside({ targets: [target], disabled });
      return d;
    });
    flush();
    expect(sibling.getAttribute("aria-hidden")).toBeNull();

    setDisabled(false);
    flush();
    expect(sibling.getAttribute("aria-hidden")).toBe("true");
    dispose();
  });

  it("stops hiding when disabled changes from false to true", () => {
    const [disabled, setDisabled] = createSignal(false);
    const dispose = createRoot(d => {
      createHideOutside({ targets: [target], disabled });
      return d;
    });
    flush();
    expect(sibling.getAttribute("aria-hidden")).toBe("true");

    setDisabled(true);
    flush();
    expect(sibling.getAttribute("aria-hidden")).toBeNull();
    dispose();
  });

  it("reacts to targets changing — newly added target becomes visible", () => {
    const extra = document.createElement("div");
    container.appendChild(extra);

    const [targets, setTargets] = createSignal([target]);
    const dispose = createRoot(d => {
      createHideOutside({ targets });
      return d;
    });
    flush();

    expect(sibling.getAttribute("aria-hidden")).toBe("true");
    expect(extra.getAttribute("aria-hidden")).toBe("true");

    setTargets([target, extra]);
    flush();

    expect(sibling.getAttribute("aria-hidden")).toBe("true"); // still outside both targets
    expect(extra.getAttribute("aria-hidden")).toBeNull(); // now a target
    dispose();
  });

  it("accepts a reactive root that limits the hidden subtree", () => {
    const outside = document.createElement("div");
    document.body.appendChild(outside);

    const dispose = createRoot(d => {
      createHideOutside({ targets: [target], root: () => container });
      return d;
    });
    flush();

    expect(sibling.getAttribute("aria-hidden")).toBe("true");
    expect(outside.getAttribute("aria-hidden")).toBeNull();

    dispose();
    document.body.removeChild(outside);
  });

  it("respects alwaysVisibleSelector — matching elements are never hidden", () => {
    sibling.setAttribute("aria-live", "assertive");
    const dispose = createRoot(d => {
      createHideOutside({ targets: [target], alwaysVisibleSelector: "[aria-live]" });
      return d;
    });
    flush();
    expect(sibling.getAttribute("aria-hidden")).toBeNull();
    dispose();
    sibling.removeAttribute("aria-live");
  });

  it("sets inert alongside aria-hidden when inert=true", () => {
    const dispose = createRoot(d => {
      createHideOutside({ targets: [target], inert: true });
      return d;
    });
    flush();
    expect(sibling.inert).toBe(true);
    dispose();
    expect(sibling.inert).toBeFalsy();
  });

  it("does not set inert when inert is omitted", () => {
    const dispose = createRoot(d => {
      createHideOutside({ targets: [target] });
      return d;
    });
    flush();
    expect(sibling.inert).toBeFalsy();
    dispose();
  });
});
