import { describe, expect, it } from "vitest";
import { createComponent, createMemo, createRoot, Loading } from "solid-js";
import { renderToStream, renderToString } from "@solidjs/web";
import { createSSE, createSSEStream } from "../src/index.js";

// Server stubs used to throw `new NotReadyError("<message>")`. Solid treats that argument as the
// pending *source* and calls `.then` on it, so a read inside <Loading> crashed SSR. A value that
// only exists in the browser stays pending instead: <Loading> renders its fallback.
const renderModes = {
  renderToString: (app: () => unknown) => renderToString(app as any),
  renderToStream: (app: () => unknown) => renderToStream(app as any) as unknown as Promise<string>,
};

const inLoading = (read: () => unknown) =>
  createComponent(Loading, {
    fallback: "pending",
    get children() {
      return (() => String(read())) as any;
    },
  });

describe("SSR", () => {
  it("returns safe stubs without touching EventSource", () =>
    createRoot(dispose => {
      const sse = createSSE("https://example.com/events");
      expect(sse.source()).toBeUndefined();
      expect(sse.readyState()).toBe(2);
      expect(() => sse.close()).not.toThrow();
      expect(() => sse.reconnect()).not.toThrow();
      dispose();
    }));

  it("exposes initialValue in SSR data stub", () =>
    createRoot(dispose => {
      const { data } = createSSE("https://example.com/events", {
        initialValue: "loading",
      });
      expect(data()).toBe("loading");
      dispose();
    }));
});

describe("SSR inside <Loading>", () => {
  for (const [mode, render] of Object.entries(renderModes)) {
    it(`createSSE() data() renders the <Loading> fallback (${mode})`, async () => {
      const html = await render(() => {
        const { data } = createSSE("https://example.com/events");
        return inLoading(() => data());
      });
      expect(html).toContain("pending");
    });

    it(`createSSE() data() through a component-body memo renders the <Loading> fallback (${mode})`, async () => {
      const html = await render(() => {
        const { data } = createSSE("https://example.com/events");
        const value = createMemo(() => data());
        return inLoading(value);
      });
      expect(html).toContain("pending");
    });
  }

  for (const [mode, render] of Object.entries(renderModes)) {
    it(`createSSEStream() renders the <Loading> fallback (${mode})`, async () => {
      const html = await render(() => {
        const data = createSSEStream("https://example.com/events");
        return inLoading(() => data());
      });
      expect(html).toContain("pending");
    });

    it(`createSSEStream() through a component-body memo renders the <Loading> fallback (${mode})`, async () => {
      const html = await render(() => {
        const data = createSSEStream("https://example.com/events");
        const value = createMemo(() => data());
        return inLoading(value);
      });
      expect(html).toContain("pending");
    });
  }

  it("createSSE() with initialValue renders it", async () => {
    const html = await renderModes.renderToStream(() => {
      const { data } = createSSE("https://example.com/events", { initialValue: "seed" });
      return inLoading(() => data());
    });
    expect(html).toContain("seed");
  });
});
