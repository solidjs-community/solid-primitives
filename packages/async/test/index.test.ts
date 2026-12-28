import { describe, test, expect } from "vitest";
import { createEffect, createMemo, createRoot, createSignal, flush } from "solid-js";
import {
  fromStream,
  fromJSONStream,
  makeAbortable,
  createAbortable,
  makeRetrying,
  createAggregated,
} from "../src/index.js";

const delay = (ms = 50) => new Promise<void>(resolve => setTimeout(resolve, ms));

describe("fromStream", () => {
  const createStream = (data: string) =>
    new ReadableStream({
      start(controller) {
        const chars = data[Symbol.iterator]();
        const encoder = new TextEncoder();
        const step = () => {
          const { value, done } = chars.next();
          if (done) return controller.close();
          controller.enqueue(encoder.encode(value));
          delay(15).then(step);
        };
        delay().then(step);
      },
      pull(_controller) {},
      cancel: () => {},
    });

  test(
    "streams from response",
    () =>
      new Promise<void>(resolve =>
        createRoot(dispose => {
          const data = "solid is great!";
          const stream = createMemo(
            fromStream(() =>
              delay().then(() => {
                return new Response(createStream(data));
              }),
            ),
          );

          createEffect(stream, parts => {
            expect(data.slice(0, parts.length)).toBe(parts);
            if (parts.length === data.length) {
              queueMicrotask(dispose);
              resolve();
            }
          });
        }),
      ),
    2000,
  );

  test(
    "streams from web stream",
    () =>
      new Promise<void>(resolve =>
        createRoot(dispose => {
          const data = "solid is great!";
          const stream = createMemo(
            fromStream(() =>
              delay().then(() => {
                return createStream(data);
              }),
            ),
          );

          createEffect(stream, parts => {
            expect(data.slice(0, parts.length)).toBe(parts);
            if (parts.length === data.length) {
              queueMicrotask(dispose);
              resolve();
            }
          });
        }),
      ),
    2000,
  );
});

describe("fromJSONStream", () => {
  const createStream = (data: string[]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        const parts = data[Symbol.iterator]();
        const encoder = new TextEncoder();
        const step = () => {
          const { value, done } = parts.next();
          if (done) return controller.close();
          controller.enqueue(encoder.encode(value));
          delay(15).then(step);
        };
        delay().then(step);
      },
      pull(_controller) {},
      cancel: () => {},
    });

  test("streams partial JSON from response", () =>
    new Promise<void>(resolve =>
      createRoot(dispose => {
        const data = ['{"test": tru', 'e, "data": [1, 2, ', '3], "solid": "is great!"}'];
        const expected = [
          { test: true },
          { test: true, data: [1, 2] },
          { test: true, data: [1, 2, 3], solid: "is great!" },
        ];
        const stream = createMemo(fromJSONStream(() => createStream(data)));
        createEffect(stream, json => {
          expect(json).toEqual(expected.shift());
          if (!expected.length) {
            queueMicrotask(dispose);
            resolve();
          }
        });
      }),
    ));

  const collect = async (chunks: string[]) => {
    const values: unknown[] = [];
    for await (const value of fromJSONStream(() => createStream(chunks))()) values.push(value);
    return values;
  };

  test("treats brackets and escaped quotes inside a string as text", async () => {
    expect(await collect(['{"text": "see [1', ' and {2", "ok": true}'])).toEqual([
      { text: "see [1" },
      { text: "see [1 and {2", ok: true },
    ]);
    expect(await collect(['{"text": "a \\"quoted', ' word"}'])).toEqual([
      { text: 'a "quoted' },
      { text: 'a "quoted word' },
    ]);
  });

  test("does not complete or cut the text of an unfinished string", async () => {
    expect(await collect(['{"text": "yes, t', "hanks,", ' bye"}'])).toEqual([
      { text: "yes, t" },
      { text: "yes, thanks," },
      { text: "yes, thanks, bye" },
    ]);
  });
});

describe("makeAbortable", () => {
  test("makes a fetcher abortable", () => {
    const [signal, abort] = makeAbortable();
    const signal1 = signal();
    expect(signal1.aborted, "first signal should not be initially aborted").toBeFalsy();
    const signal2 = signal();
    flush();
    expect(signal1.aborted, "first signal should be aborted after new request").toBeTruthy();
    expect(signal2, "already aborted signal should not be re-used").not.toBe(signal1);
    expect(signal2.aborted, "second signal should not be initially aborted").toBeFalsy();
    abort();
    expect(signal2.aborted, "signal should be aborted when calling abort()").toBeTruthy();
  });

  test("aborts on chained signal abort", () => {
    const [sig1, abort] = makeAbortable();
    const [sig2] = makeAbortable({ chainTo: sig1 });
    const signal1 = sig1(),
      signal2 = sig2();
    expect(signal1.aborted, "first signal should not be initially aborted").toBeFalsy();
    abort();
    expect(
      signal2.aborted,
      "chained signal was not aborted by the chained signal abort",
    ).toBeTruthy();
  });

  test("chained signal does not abort its parent", () => {
    const [sig1] = makeAbortable();
    const [sig2, abort] = makeAbortable({ chainTo: sig1 });
    const signal1 = sig1(),
      signal2 = sig2();
    expect(signal2.aborted, "second signal should not be initially aborted").toBeFalsy();
    abort();
    expect(signal1.aborted, "signal chaining works in the wrong direction").toBeFalsy();
  });

  test("filters (only) abort errors", async () => {
    class AbortError extends Error {
      constructor(msg: string) {
        super(msg);
      }
      name = "AbortError";
    }
    const [_signal, _abort, filterAbortError] = makeAbortable();
    await Promise.reject(new AbortError("test"))
      .catch(filterAbortError)
      .then(resolution => expect(resolution).toBeUndefined())
      .catch(err => expect.fail(err.message || "failed with error"));
    const noAbortError = new Error("not an AbortError");
    await Promise.reject(noAbortError)
      .catch(filterAbortError)
      .then(() => expect.fail("filtered error that was not an AbortError"))
      .catch(err => expect(err).toBe(noAbortError));
  });

  // rejects with the reason of the signal, like fetch does
  const request = (signal: AbortSignal) =>
    new Promise<string>((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason)),
    );

  test("filters the rejection of a request that was aborted with a reason", async () => {
    const [parentSignal, abortParent] = makeAbortable();
    const [signal, abort, filterAbortError] = makeAbortable({ timeout: 10, chainTo: parentSignal });
    parentSignal();

    const refetched = request(signal()).catch(filterAbortError);
    const timedOut = request(signal()).catch(filterAbortError);
    await expect(refetched).resolves.toBeUndefined();
    await expect(timedOut).resolves.toBeUndefined();

    const chained = request(signal()).catch(filterAbortError);
    abortParent();
    await expect(chained).resolves.toBeUndefined();

    const aborted = request(signal()).catch(filterAbortError);
    abort("cancelled by the user");
    await expect(aborted).resolves.toBeUndefined();
  });

  test("re-throws rejections that are not the reason of an abort", async () => {
    const [, , filterAbortError] = makeAbortable();
    await expect(Promise.reject("offline").catch(filterAbortError)).rejects.toBe("offline");
    await expect(Promise.reject(undefined).catch(filterAbortError)).rejects.toBeUndefined();
  });

  test("re-throws the reason of an abort that had no signal to abort", async () => {
    const [signal, abort, filterAbortError] = makeAbortable();
    abort("offline");
    signal();
    await expect(Promise.reject("offline").catch(filterAbortError)).rejects.toBe("offline");
  });
});

describe("createAbortable", () => {
  test("aborts on cleanup", () => {
    const [dispose, signal] = createRoot(dispose => [dispose, createAbortable()[0]()]);
    expect(signal.aborted).toBeFalsy();
    dispose();
    expect(signal.aborted).toBeTruthy();
  });
});

describe("makeRetrying", () => {
  test("makes a fetcher retry in case of error", async () => {
    let calls = 0;
    const fetcher = (_prev: unknown) =>
      calls++ === 0 ? Promise.reject(new Error("retry")) : Promise.resolve(true);
    const wrapped = makeRetrying(fetcher, { delay: 15 });
    expect(await wrapped()[Symbol.asyncIterator]().next()).toEqual({ done: false, value: true });
  });

  test("throws after the retry limit", async () => {
    let calls = 0;
    const fetcher = (_prev: unknown) =>
      calls++ < 4 ? Promise.reject(new Error("retry")) : Promise.resolve(true);
    const wrapped = makeRetrying(fetcher, { delay: 15 });
    const result = wrapped()[Symbol.asyncIterator]().next();
    await expect(result).rejects.toThrow();
  });

  test("starts every call with all its retries", async () => {
    let calls = 0;
    // every other request fails, so each call needs exactly one retry
    const fetcher = () =>
      calls++ % 2 === 0 ? Promise.reject(new Error("retry")) : Promise.resolve(calls);
    const wrapped = makeRetrying(fetcher, { delay: 0, retries: 1 });
    expect(await wrapped().next()).toEqual({ done: false, value: 2 });
    expect(await wrapped().next()).toEqual({ done: false, value: 4 });
    expect(await wrapped().next()).toEqual({ done: false, value: 6 });
  });
});

describe("makeAggregated", () => {
  test("aggregates arrays", () =>
    new Promise<void>(resolve =>
      createRoot(dispose => {
        const [data, addData] = createSignal<string[]>();
        const memo = createMemo(() => Promise.resolve(data()));
        const aggregated = createAggregated(memo);
        let run = 0;
        createEffect(aggregated, aggregate => {
          if (run === 0) {
            expect(aggregate, "initially undefined").toBeUndefined();
            addData(["one"]);
          } else if (run === 1) {
            expect(aggregate, "adding initial data works").toEqual(["one"]);
            addData(["two"]);
          } else if (run === 2) {
            expect(aggregate, "adding another point of data works").toEqual(["one", "two"]);
            addData(["three", "four"]);
          } else if (run === 3) {
            expect(aggregate, "adding multiple data points works").toEqual([
              "one",
              "two",
              "three",
              "four",
            ]);
            queueMicrotask(dispose);
            resolve();
          }
          run++;
        });
      }),
    ));
  test("aggregates objects", () =>
    new Promise<void>(resolve =>
      createRoot(dispose => {
        const [data, addData] = createSignal<Record<string, string>>();
        const memo = createMemo(() => Promise.resolve(data()));
        const aggregated = createAggregated(memo);
        let run = 0;
        createEffect(aggregated, aggregate => {
          if (run === 0) {
            expect(aggregate, "initially undefined").toBeUndefined();
            addData({ one: "one" });
          } else if (run === 1) {
            expect(aggregate, "adding initial data works").toEqual({ one: "one" });
            addData({ two: "two" });
          } else if (run === 2) {
            expect(aggregate, "adding another point of data works").toEqual({
              one: "one",
              two: "two",
            });
            addData({ three: "three", four: "four" });
          } else if (run === 3) {
            expect(aggregate, "adding multiple data points works").toEqual({
              one: "one",
              two: "two",
              three: "three",
              four: "four",
            });
            queueMicrotask(dispose);
            resolve();
          }
          run++;
        });
      }),
    ));
  test("aggregates strings", () =>
    new Promise<void>(resolve =>
      createRoot(dispose => {
        const [data, addData] = createSignal<string>();
        const memo = createMemo(() => Promise.resolve(data()));
        const aggregated = createAggregated(memo);
        let run = 0;
        createEffect(aggregated, aggregate => {
          if (run === 0) {
            expect(aggregate, "initially undefined").toBeUndefined();
            addData("one ");
          } else if (run === 1) {
            expect(aggregate, "adding initial data works").toBe("one ");
            addData("two ");
          } else if (run === 2) {
            expect(aggregate, "adding another point of data works").toBe("one two ");
            addData("three four");
          } else if (run === 3) {
            expect(aggregate, "adding multiple data points works").toBe("one two three four");
            queueMicrotask(dispose);
            resolve();
          }
          run++;
        });
      }),
    ));
  test("aggregates numbers", () =>
    new Promise<void>(resolve =>
      createRoot(dispose => {
        const [data, addData] = createSignal<number>();
        const memo = createMemo(() => Promise.resolve(data()));
        const aggregated = createAggregated(memo);
        let run = 0;
        createEffect(aggregated, aggregate => {
          if (run === 0) {
            expect(aggregate, "initially undefined").toBeUndefined();
            addData(1);
          } else if (run === 1) {
            expect(aggregate, "adding initial data works").toEqual([1]);
            addData(2);
          } else if (run === 2) {
            expect(aggregate, "adding another point of data works").toEqual([1, 2]);
            queueMicrotask(dispose);
            resolve();
          }
          run++;
        });
      }),
    ));
  test("keeps falsy values", () => {
    const [data, addData] = createSignal<number | boolean | string | null>(1);
    const [aggregated, dispose] = createRoot(dispose => [
      createAggregated(data, [] as any[]),
      dispose,
    ]);
    for (const value of [0, null, false, "", 2]) {
      flush();
      addData(value);
    }
    flush();
    expect(aggregated()).toEqual([1, 0, false, "", 2]);
    dispose();
  });
  test("an initial value [] allows to aggregate objects into arrays", () =>
    new Promise<void>(resolve =>
      createRoot(dispose => {
        const [data, addData] = createSignal<Record<string, string>>();
        const memo = createMemo(() => Promise.resolve(data()));
        const aggregated = createAggregated(memo, []);
        let run = 0;
        createEffect(aggregated, aggregate => {
          if (run === 0) {
            expect(aggregate, "initial value").toEqual([]);
            addData({ one: "one" });
          } else if (run === 1) {
            expect(aggregate, "adding initial data works").toEqual([{ one: "one" }]);
            addData({ two: "two" });
          } else if (run === 2) {
            expect(aggregate, "adding another point of data works").toEqual([
              { one: "one" },
              { two: "two" },
            ]);
            queueMicrotask(dispose);
            resolve();
          }
          run++;
        });
      }),
    ));
});
