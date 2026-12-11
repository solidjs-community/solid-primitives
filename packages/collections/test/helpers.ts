import { afterEach } from "vitest";
import { createEffect, createRoot, flush } from "solid-js";

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
  flush();
});

/** Run `fn` in a root disposed after the current test. */
export function root<T>(fn: () => T): T {
  return createRoot(dispose => {
    disposers.push(dispose);
    return fn();
  });
}

/** Count how often `read` reruns and record each value it produced. */
export function observe<T>(read: () => T) {
  const result = { runs: 0, values: [] as T[], dispose: () => {} };
  createRoot(dispose => {
    disposers.push(dispose);
    result.dispose = dispose;
    createEffect(
      () => {
        result.runs++;
        return read();
      },
      value => {
        result.values.push(value);
      },
    );
  });
  flush();
  return result;
}

export async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  flush();
}

export function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
