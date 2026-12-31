// @vitest-environment node
import { createRoot, createSignal, flush } from "solid-js";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createScriptLoader } from "../src/index.js";
import { JSDOM } from "jsdom";

vi.useFakeTimers();

const dom = new JSDOM("<!doctype html><title>.</title>", {
  resources: "usable",
  runScripts: "dangerously",
  url: "http://localhost:3000",
});
const g = globalThis as any;
g.window = dom.window;
g.document = window.document;
g.Event = dom.window.Event;
g.EventTarget = dom.window.EventTarget;

const dispatchAndWait = (script?: HTMLScriptElement, name: "load" | "error" = "load") =>
  new Promise<void>(resolve => {
    script?.addEventListener(name, () => {
      resolve();
    });
    script?.dispatchEvent(new Event(name));
  });

describe("createScriptLoader", () => {
  const http = require("node:http");
  const server = http
    .createServer(
      (
        _: unknown,
        res: NodeJS.WritableStream & {
          writeHead: (status: number, header: Record<string, string>) => void;
        },
      ) => {
        res.writeHead(200, { "Content-Type": "text/javascript" });
        res.write("scriptLoaderTest = true");
        res.end();
      },
    )
    .listen(12345, "127.0.0.1");

  afterAll(() => server.close());

  it("will create a script tag with src", () =>
    createRoot(dispose => {
      createScriptLoader({ src: "http://127.0.0.1:12345/script.js" });
      vi.runAllTimers();
      const script = document.querySelector('script[src="http://127.0.0.1:12345/script.js"]');
      expect(script).toBeInstanceOf(window.HTMLScriptElement);
      dispose();
    }));

  it("will create a script tag with textContent", () =>
    createRoot(dispose => {
      const src = "!(function(){ window.test = true; })();";
      const script = createRoot(() => createScriptLoader({ src }));
      vi.runAllTimers();
      expect(script).toBeInstanceOf(window.HTMLScriptElement);
      expect(script?.textContent).toBe(src);
      dispose();
    }));

  it("will call the onload handler", async () => {
    createRoot(dispose => {
      let loadCalled = false;
      const script = createScriptLoader({
        src: "http://127.0.0.1:12345/script.js",
        onLoad: () => {
          loadCalled = true;
        },
      });
      vi.runAllTimers();
      dispatchAndWait(script, "load");
      expect(loadCalled).toBe(true);
      dispose();
    });
  });

  it("will call the onerror handler", async () => {
    createRoot(dispose => {
      let errorCalled = false;
      const script = createScriptLoader({
        src: "http://127.0.0.1:12345/script.js",
        onError: () => {
          errorCalled = true;
        },
      });
      vi.runAllTimers();
      dispatchAndWait(script, "error");
      expect(errorCalled).toBe(true);
      dispose();
    });
  });

  it("will update the url from an accessor", async () => {
    const actualSrcUrls: (string | undefined)[] = [];
    const [src, setSrc] = createSignal("http://127.0.0.1:12345/script.js");
    let dispose!: () => void;
    const script = createRoot(d => {
      dispose = d;
      return createScriptLoader({
        src: src,
        onLoad: () => setSrc("http://127.0.0.1:12345/script2.js"),
      });
    });
    actualSrcUrls.push(script?.src);
    await dispatchAndWait(script, "load");
    flush();
    actualSrcUrls.push(script?.src);
    dispose();
    expect(actualSrcUrls).toEqual([
      "http://127.0.0.1:12345/script.js",
      "http://127.0.0.1:12345/script2.js",
    ]);
  });

  it("will automatically remove the script tag on disposal", async () => {
    const script = createRoot(dispose => {
      const script = createScriptLoader({ src: "http://127.0.0.1:12345/script.js" });
      vi.runAllTimers();
      dispose();
      return script;
    });
    // need to wait a tick for the dispose to happen
    await Promise.resolve();
    expect(script).toBeInstanceOf(window.HTMLScriptElement);
    expect(script?.parentNode).not.toBe(document.head);
  });

  it("will actually load a script", () =>
    new Promise<void>((resolve, reject) => {
      vi.useRealTimers();
      createRoot(dispose => {
        const teardown = () => {
          try {
            expect((window as any).scriptLoaderTest).toBe(true);
          } catch (e) {
            reject(e);
          }
          server.closeAllConnections();
          server.close();
          dispose();
          resolve();
        };
        const timeout = setTimeout(teardown, 1000);
        const s = createScriptLoader({
          src: "http://127.0.0.1:12345",
        });
        s?.addEventListener("load", () => {
          clearTimeout(timeout);
          teardown();
        });
      });
    }));

  it.each([
    "https://example.com/script.js",
    "HTTPS://example.com/script.js",
    "//example.com/script.js",
    "/script.js",
    "./script.js",
    "../js/script.js",
    "js/script.js",
    "blob:http://localhost/0b4b1a4e",
    "data:text/javascript,void 0",
  ])("takes %j as a URL", src => {
    const [script, dispose] = createRoot(dispose => [
      createScriptLoader({ src, type: "text/x-inert" }),
      dispose,
    ]);
    flush();
    expect(script?.getAttribute("src")).toBe(src);
    expect(script?.textContent).toBe("");
    dispose();
  });

  it.each([
    "void 0",
    "!(function(){ window.test = true; })();",
    "/* analytics */ window.test = true;",
    "/*! license */window.test=true",
    "// analytics\nwindow.test = true;",
  ])("takes %j as code", src => {
    const [script, dispose] = createRoot(dispose => [
      createScriptLoader({ src, type: "text/x-inert" }),
      dispose,
    ]);
    flush();
    expect(script?.hasAttribute("src")).toBe(false);
    expect(script?.textContent).toBe(src);
    dispose();
  });
});
