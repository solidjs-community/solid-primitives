import { describe, it, expect } from "vitest";
import { flush } from "solid-js";
import {
  expectPrimitiveHydrates,
  renderHydrationRoundTrip,
} from "../../../scripts/test-utils/hydration-harness.ts";

const imports = `import {
  createDate,
  createDateNow,
  createTimeDifference,
  createTimeDifferenceFromNow,
  createTimeAgo,
  createCountdown,
  createCountdownFromNow,
} from "@solid-primitives/date";`;

// createDateNow's interval effect is client-only and transparent, so neither it nor the
// primitives built on it shift hydration ids (#1181). Each value is also rendered, as the docs show.
const cases: [string, string, string?][] = [
  ["createDate", `const [date] = createDate(0);`, `<b>{date().getTime()}</b>`],
  ["createDateNow()", `const [now] = createDateNow();`, `<b>{now().getTime()}</b>`],
  ["createDateNow(false)", `const [now] = createDateNow(false);`, `<b>{now().getTime()}</b>`],
  ["createDateNow(accessor)", `const [now] = createDateNow(() => 1000);`],
  ["createTimeDifference", `const [diff] = createTimeDifference(0, 1000);`, `<b>{diff()}</b>`],
  [
    "createTimeDifferenceFromNow",
    `const [diff] = createTimeDifferenceFromNow(new Date(2000, 0, 1));`,
  ],
  ["createTimeAgo", `const [timeAgo] = createTimeAgo(new Date(2000, 0, 1));`, `<b>{timeAgo()}</b>`],
  [
    "createCountdown",
    `const countdown = createCountdown(0, 90_000);`,
    `<b>{countdown.minutes}</b>`,
  ],
  [
    "createCountdownFromNow",
    `const [countdown] = createCountdownFromNow(new Date(2000, 0, 1));`,
    `<b>{countdown.days}</b>`,
  ],
];

describe("date hydration", () => {
  it.each(cases)("%s keeps later siblings hydrating", (_, setup, body) =>
    expectPrimitiveHydrates({ imports, setup, body }, import.meta.dirname),
  );
});

// The client can't know the server's `new Date()`, and Solid keeps the server-rendered text while
// hydrating. Once the hydration pass that created it settles, `now` is refreshed so the page shows
// the client's time, even when automatic updates are disabled. The refresh is written from an
// effect, so it reaches the DOM in the next flush. A rendered value only changes if the refresh
// reads a later time than the hydrating client did (the primitive retries a millisecond later
// otherwise), so `letTimePass` makes sure the refresh is synchronous.
const letTimePass = `const t = Date.now();
  while (Date.now() - t < 2);`;
describe("date hydration: values read during render", () => {
  it("createDateNow(false) shows the client's time after hydration", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [now] = createDateNow(false);
  (globalThis as any).__dateNow = now;
  ${letTimePass}`,
        body: `<b id="value">{now().getTime()}</b>`,
        inspect: container => {
          const now = (globalThis as any).__dateNow as () => Date;
          delete (globalThis as any).__dateNow;
          flush();
          expect(container.querySelector("#value")!.textContent).toBe(String(now().getTime()));
        },
      },
      import.meta.dirname,
    ));

  it("createTimeAgo with no interval shows the client's difference after hydration", () =>
    expectPrimitiveHydrates(
      {
        imports,
        setup: `const [, { difference }] = createTimeAgo(new Date(2000, 0, 1), { interval: () => false });
  (globalThis as any).__dateDiff = difference;
  ${letTimePass}`,
        body: `<b id="value">{difference()}</b>`,
        inspect: container => {
          const difference = (globalThis as any).__dateDiff as () => number;
          delete (globalThis as any).__dateDiff;
          flush();
          expect(container.querySelector("#value")!.textContent).toBe(String(difference()));
        },
      },
      import.meta.dirname,
    ));

  it("createDateNow disposed before hydration settles does not update or leak timers", async () => {
    const g = globalThis as any;
    const result = await renderHydrationRoundTrip(
      `import { createRoot, isHydrating, untrack } from "solid-js";
import { createDateNow } from "@solid-primitives/date";
const g = globalThis as any;
export default function App() {
  createRoot(
    dispose => {
      const [now] = createDateNow(10);
      if (typeof document !== "undefined")
        g.__disposedDate = { hydrating: isHydrating(), initial: untrack(now).getTime(), now };
      dispose();
    },
    { transparent: true },
  );
  return <p id="ok">ok</p>;
}`,
      import.meta.dirname,
    );
    try {
      expect(result.consoleMessages).toEqual([]);
      expect(g.__disposedDate.hydrating).toBe(true);
      await new Promise(r => setTimeout(r, 30));
      expect(g.__disposedDate.now().getTime()).toBe(g.__disposedDate.initial);
    } finally {
      delete g.__disposedDate;
      result.cleanup();
    }
  });
});
