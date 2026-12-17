import { expect, it } from "vitest";
import { renderStagedStream } from "../../../scripts/test-utils/staged-stream-harness.ts";

const APP = `
import { createMemo, createSignal, isHydrating, Loading, Show } from "solid-js";
import { createHydrationEndTracker, createHydrationSettled } from "@solid-primitives/utils";
const wait = (ms: number, v: string) => new Promise<string>(r => setTimeout(() => r(v), ms));
export default function App() {
  const track = createHydrationEndTracker();
  const settled = createHydrationSettled();
  const read = () => { if (isHydrating()) { track(); return "server"; } return settled() ? "live" : "x"; };
  const [show, setShow] = createSignal(true);
  const a = createMemo(async () => wait(30, "A"));
  return (
    <div>
      <button id="shell" onClick={() => setShow(false)}>{read()}</button>
      <Show when={show()}>
        <Loading fallback={<i>a…</i>}><i id="a">{a()}</i></Loading>
      </Show>
    </div>
  );
}
`;

// Solid drains hydration-end callbacks when the last pending boundary goes away, and that can
// happen while it disposes a computation: here the shell removes a streamed <Loading> before it
// resolved. The helpers' signals are written from those callbacks, so they need `ownedWrite`.
it("disposing a pending boundary doesn't throw from the hydration helpers", async () => {
  const stream = await renderStagedStream(APP, import.meta.dirname);
  const errors: unknown[] = [];
  const onErr = (e: ErrorEvent) => errors.push(e.error);
  window.addEventListener("error", onErr);
  try {
    await stream.hydrateShell();
    const { flush } = await import("solid-js");
    let thrown: unknown;
    try {
      (document.getElementById("shell") as HTMLButtonElement).click();
      flush();
      await Promise.resolve();
      flush();
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeUndefined();
    expect(errors).toEqual([]);
    expect(stream.consoleMessages).toEqual([]);
    expect(document.getElementById("shell")?.textContent).toBe("live");
  } finally {
    window.removeEventListener("error", onErr);
    stream.cleanup();
  }
});
