import "./setup";
import { createRoot } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copyToClipboard, createCopyToClipboard, writeClipboard } from "../src/index.js";

// Simulates an insecure context: the async Clipboard API is missing and only
// `document.execCommand("copy")` is available.
describe("execCommand fallback", () => {
  const originalClipboard = navigator.clipboard;
  let execCommand: ReturnType<typeof vi.fn>;
  let copied: { text: string; parent: Element | null; focused: boolean }[];

  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    copied = [];
    execCommand = vi.fn((command: string) => {
      const el = document.activeElement as HTMLTextAreaElement;
      if (command !== "copy" || !(el instanceof HTMLTextAreaElement)) return false;
      copied.push({
        text: el.value.slice(el.selectionStart, el.selectionEnd),
        parent: el.parentElement,
        focused: true,
      });
      return true;
    });
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: originalClipboard,
      configurable: true,
    });
    // jsdom doesn't implement execCommand; remove the stub.
    delete (document as any).execCommand;
    document.body.innerHTML = "";
  });

  it("copies text through a temporary textarea in document.body", async () => {
    await writeClipboard("Hello");
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(copied).toEqual([{ text: "Hello", parent: document.body, focused: true }]);
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("mounts the textarea in the given container", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    await writeClipboard("Inside", { container });
    expect(copied[0]!.parent).toBe(container);
    expect(container.querySelector("textarea")).toBeNull();
  });

  it("restores focus to the previously focused element", async () => {
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();
    await writeClipboard("Hello");
    expect(document.activeElement).toBe(button);
  });

  it("rejects when execCommand reports failure, and still cleans up", async () => {
    execCommand.mockReturnValue(false);
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();
    await expect(writeClipboard("Hello")).rejects.toThrow();
    expect(document.querySelector("textarea")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("rejects when execCommand is unavailable too", async () => {
    delete (document as any).execCommand;
    await expect(writeClipboard("Hello")).rejects.toThrow();
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("rejects ClipboardItem arrays without trying execCommand", async () => {
    const item = { types: ["text/plain"] } as unknown as ClipboardItem;
    await expect(writeClipboard([item])).rejects.toThrow("not available");
    expect(execCommand).not.toHaveBeenCalled();
  });

  it("createCopyToClipboard copies through the fallback into its container", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    let api!: ReturnType<typeof createCopyToClipboard>;
    const dispose = createRoot(d => {
      api = createCopyToClipboard({ container: () => container });
      return d;
    });
    await expect(api.copy("Copied")).resolves.toBe(true);
    expect(api.status()).toBe("copied");
    expect(copied).toEqual([{ text: "Copied", parent: container, focused: true }]);
    dispose();
  });

  it("createCopyToClipboard reports an error when the fallback fails", async () => {
    execCommand.mockReturnValue(false);
    let api!: ReturnType<typeof createCopyToClipboard>;
    const dispose = createRoot(d => {
      api = createCopyToClipboard();
      return d;
    });
    await expect(api.copy("Nope")).resolves.toBe(false);
    expect(api.status()).toBe("error");
    dispose();
  });

  it("copyToClipboard directive falls back too", async () => {
    const button = document.createElement("button");
    document.body.appendChild(button);
    const dispose = createRoot(d => {
      copyToClipboard({ value: "From directive" })(button);
      return d;
    });
    button.click();
    await Promise.resolve();
    expect(copied.map(c => c.text)).toEqual(["From directive"]);
    dispose();
  });
});

describe("with the async Clipboard API", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (document as any).execCommand;
  });

  it("uses navigator.clipboard.writeText and never execCommand", async () => {
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    await writeClipboard("Hello", { container: document.body });
    expect(writeText).toHaveBeenCalledWith("Hello");
    expect(execCommand).not.toHaveBeenCalled();
  });

  it("doesn't fall back when writeText rejects", async () => {
    const error = new DOMException("denied", "NotAllowedError");
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(error);
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    await expect(writeClipboard("Hello")).rejects.toBe(error);
    expect(execCommand).not.toHaveBeenCalled();
  });
});
