import { vi } from "vitest";

/**
 * Replaces `requestAnimationFrame`/`cancelAnimationFrame` with a manual queue, so a test can
 * tell work deferred to the next frame (e.g. by `afterHydration`) apart from work done inside
 * `hydrate()`. Undo with `vi.unstubAllGlobals()`.
 */
export function stubAnimationFrames() {
  let nextId = 1;
  const queue = new Map<number, FrameRequestCallback>();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = nextId++;
    queue.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    queue.delete(id);
  });
  return {
    /** Number of frame callbacks waiting to run. */
    get pending() {
      return queue.size;
    },
    /** Runs the queued frame callbacks (not ones they schedule), then lets Solid's microtask flush run. */
    async flush() {
      const callbacks = [...queue.values()];
      queue.clear();
      for (const cb of callbacks) cb(performance.now());
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}
