import "./setup";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createEffect, createRoot, flush, resolve } from "solid-js";
import {
  createWS,
  createWSState,
  createWSMessage,
  createReconnectingWS,
  makeReconnectingWS,
  makeHeartbeatWS,
  makeWS,
  wsMessageIterable,
  createWSData,
  createWSStore,
} from "../src/index.js";

beforeAll(() => {
  vi.useFakeTimers();
});

beforeEach(() => {
  vi.clearAllTimers();
});

afterAll(() => {
  vi.useRealTimers();
});

describe("makeWS", () => {
  it("creates a web socket and opens it", () => {
    const ws = makeWS("ws://localhost:5000");
    expect(ws).toBeInstanceOf(WebSocket);
    expect(ws.readyState).toBe(0);
    vi.advanceTimersToNextTimer();
    expect(ws.readyState).toBe(1);
    ws.close();
  });
  it("does not throw when attempting to send while not yet open", () => {
    const ws = makeWS("ws://localhost:5000");
    expect(ws.readyState).toBe(0);
    expect(() => ws.send("it works")).not.toThrow();
    expect(WSMessages.get(ws)!).toHaveLength(0);
    vi.advanceTimersByTime(100);
    expect(WSMessages.get(ws)).toEqual(["it works"]);
    ws.close();
  });
});

describe("createWS", () => {
  it("closes the web socket on disposal", () =>
    new Promise<void>(resolve => {
      createRoot(dispose => {
        const ws = createWS("ws://localhost:5000");
        vi.spyOn(ws, "close").mockImplementation(() => resolve());
        dispose();
      });
    }));
});

describe("createWSState", () => {
  it("reacts to all changes of readyState", () =>
    new Promise<void>(resolve => {
      createRoot(dispose => {
        const ws = createWS("ws://localhost:5000");
        const state = createWSState(ws);
        expect(state()).toEqual(ws.CONNECTING);
        vi.advanceTimersByTime(20);
        flush();
        expect(state()).toEqual(ws.OPEN);
        vi.advanceTimersByTime(100);
        ws.close();
        flush();
        expect(state()).toEqual(ws.CLOSING);
        vi.advanceTimersByTime(80);
        flush();
        expect(state()).toEqual(ws.CLOSED);
        dispose();
        resolve();
      });
    }));
  it("is closed after close() while waiting to reconnect", () =>
    createRoot(dispose => {
      const ws = makeReconnectingWS("ws://localhost:5000");
      const state = createWSState(ws);
      vi.advanceTimersByTime(10);
      ws.dispatchEvent(new Event("close"));
      ws.close();
      flush();
      expect(state()).toBe(3);
      dispose();
    }));
  it("stays open when a replaced web socket closes late", () =>
    createRoot(dispose => {
      const ws = makeReconnectingWS("ws://localhost:5000");
      const state = createWSState(ws);
      vi.advanceTimersByTime(20);
      ws.reconnect();
      vi.advanceTimersByTime(60); // new open at 30, old close at 70
      flush();
      expect(ws.readyState).toBe(1);
      expect(state()).toBe(1);
      ws.close();
      dispose();
    }));
});

describe("createWSMessage", () => {
  it("is undefined before any messages arrive", () =>
    createRoot(dispose => {
      const ws = createWS("ws://localhost:5000");
      const message = createWSMessage<string>(ws);
      expect(message()).toBeUndefined();
      dispose();
    }));

  it("reflects the latest received message", () =>
    createRoot(dispose => {
      const ws = createWS("ws://localhost:5000");
      const message = createWSMessage<string>(ws);
      vi.advanceTimersByTime(20); // wait for open
      ws.dispatchEvent(new MessageEvent("message", { data: "hello" }));
      flush();
      expect(message()).toBe("hello");
      ws.dispatchEvent(new MessageEvent("message", { data: "world" }));
      flush();
      expect(message()).toBe("world");
      dispose();
    }));

  it("removes the event listener on disposal", () =>
    createRoot(dispose => {
      const ws = makeWS("ws://localhost:5000");
      const spy = vi.spyOn(ws, "removeEventListener");
      createWSMessage(ws);
      dispose();
      expect(spy).toHaveBeenCalledWith("message", expect.any(Function));
      ws.close();
    }));
});

describe("makeReconnectingWS", () => {
  it("reconnects after being closed by external circumstances", () => {
    const ws = makeReconnectingWS("ws://localhost:5000", undefined, { delay: 100 });
    expect(ws.readyState).toBe(0);
    vi.advanceTimersByTime(10);
    ws.dispatchEvent(new Event("close"));
    expect(ws.readyState).toBe(3);
    vi.advanceTimersByTime(500);
    expect(ws.readyState).toBe(1);
  });
  it("does not reconnect by itself with retries: 0", () => {
    const ws = makeReconnectingWS("ws://localhost:5000", undefined, { delay: 100, retries: 0 });
    vi.advanceTimersByTime(10);
    ws.dispatchEvent(new Event("close"));
    vi.advanceTimersByTime(500);
    expect(ws.readyState).toBe(3);
    ws.reconnect();
    vi.advanceTimersByTime(10);
    expect(ws.readyState).toBe(1);
    ws.close();
  });
  it("reconnects without waiting with delay: 0", () => {
    const ws = makeReconnectingWS("ws://localhost:5000", undefined, { delay: 0 });
    vi.advanceTimersByTime(10);
    ws.dispatchEvent(new Event("close"));
    vi.advanceTimersByTime(20);
    expect(ws.readyState).toBe(1);
    ws.close();
  });
  it("does not reconnect if manually closed", () => {
    const ws = makeReconnectingWS("ws://localhost:5000", undefined, { delay: 100 });
    ws.close();
    vi.advanceTimersByTime(500);
    expect(ws.readyState).toBe(3);
  });
  it("does not reconnect when closed while waiting to reconnect", () => {
    const ws = makeReconnectingWS("ws://localhost:5000", undefined, { delay: 100 });
    vi.advanceTimersByTime(10);
    ws.dispatchEvent(new Event("close"));
    vi.advanceTimersByTime(50);
    ws.close();
    vi.advanceTimersByTime(500);
    expect(ws.readyState).toBe(3);
  });
  it("does not reconnect when closed after two close events", () => {
    const ws = makeReconnectingWS("ws://localhost:5000", undefined, { delay: 100 });
    vi.advanceTimersByTime(10);
    ws.dispatchEvent(new Event("close"));
    ws.dispatchEvent(new Event("close"));
    ws.close();
    vi.advanceTimersByTime(500);
    expect(ws.readyState).toBe(3);
  });
  it("reconnects after two close events when no other retry is left", () => {
    const ws = makeReconnectingWS("ws://localhost:5000", undefined, { delay: 100, retries: 1 });
    vi.advanceTimersByTime(10);
    ws.dispatchEvent(new Event("close"));
    ws.dispatchEvent(new Event("close"));
    vi.advanceTimersByTime(500);
    expect(ws.readyState).toBe(1);
    ws.close();
  });
  it("still reconnects when close() throws while waiting to reconnect", () => {
    const previousSockets = [...WSMessages.keys()];
    const ws = makeReconnectingWS("ws://localhost:5000");
    const wsRef = [...WSMessages.keys()].find(socket => !previousSockets.includes(socket))!;
    vi.advanceTimersByTime(10);
    ws.dispatchEvent(new Event("close"));
    vi.spyOn(wsRef, "close").mockImplementationOnce(() => {
      throw new Error("invalid close code");
    });
    expect(() => ws.close(1)).toThrow();
    vi.advanceTimersByTime(3010);
    expect(ws.readyState).toBe(1);
    ws.close();
  });
  it("does not use up a retry when reconnect() ends the wait", () => {
    const ws = makeReconnectingWS("ws://localhost:5000", undefined, { retries: 1 });
    vi.advanceTimersByTime(10);
    ws.dispatchEvent(new Event("close"));
    ws.reconnect();
    vi.advanceTimersByTime(5000);
    ws.dispatchEvent(new Event("close"));
    vi.advanceTimersByTime(3010);
    expect(ws.readyState).toBe(1);
    ws.dispatchEvent(new Event("close"));
    vi.advanceTimersByTime(10000);
    expect(ws.readyState).toBe(3);
  });
  it("opens one web socket when reconnect() is called while waiting to reconnect", () => {
    WSMessages.clear();
    const ws = makeReconnectingWS("ws://localhost:5000", undefined, { delay: 100 });
    vi.advanceTimersByTime(10);
    ws.dispatchEvent(new Event("close"));
    ws.reconnect();
    const [socket] = WSMessages.keys();
    vi.advanceTimersByTime(500);
    expect([...WSMessages.keys()]).toEqual([socket]);
    ws.close();
  });
  it("does not schedule a duplicate reconnect when reconnecting while open", () => {
    const OrigWS = (globalThis as any).WebSocket;
    let socketsCreated = 0;
    (globalThis as any).WebSocket = class extends OrigWS {
      constructor(...args: any[]) {
        super(...args);
        socketsCreated++;
      }
    };
    try {
      const ws = makeReconnectingWS("ws://localhost:5000", undefined, { delay: 100 });
      vi.advanceTimersByTime(10); // ws1 opens
      ws.reconnect(); // closes ws1, immediately creates ws2
      // 50ms: ws1 fires close event — without the fix the orphaned listener
      // would schedule getWS() again, creating ws3 after another 100ms
      vi.advanceTimersByTime(160);
      ws.close();
    } finally {
      (globalThis as any).WebSocket = OrigWS;
    }
    expect(socketsCreated).toBe(2);
  });
});

describe("createReconnectingWS", () => {
  it("closes the web socket on disposal", () =>
    new Promise<void>(resolve => {
      createRoot(dispose => {
        const ws = createReconnectingWS("ws://localhost:5000", undefined, { delay: 100 });
        vi.spyOn(ws, "close").mockImplementation(() => resolve());
        dispose();
      });
    }));
  it("does not reconnect when disposed while waiting to reconnect", () => {
    const [ws, dispose] = createRoot(dispose => [
      createReconnectingWS("ws://localhost:5000", undefined, { delay: 100 }),
      dispose,
    ]);
    vi.advanceTimersByTime(10);
    ws.dispatchEvent(new Event("close"));
    dispose();
    vi.advanceTimersByTime(500);
    expect(ws.readyState).toBe(3);
  });
});

describe("makeHeartbeatWS", () => {
  it("sends a heartbeat", () => {
    const previousSockets = [...WSMessages.keys()];
    const ws = makeHeartbeatWS(
      makeReconnectingWS("ws://localhost:5000", undefined, { delay: 100 }),
    );
    const wsRef = [...WSMessages.keys()].find(socket => !previousSockets.includes(socket));
    vi.advanceTimersByTime(2500);
    expect(WSMessages.get(wsRef!)).toEqual(["ping"]);
    expect(ws.readyState).toBe(1);
  });
  it("reconnects after the pong is missing", () => {
    const previousSockets = [...WSMessages.keys()];
    const ws = makeHeartbeatWS(
      makeReconnectingWS("ws://localhost:5000", undefined, { delay: 100 }),
    );
    const wsRef = [...WSMessages.keys()].find(socket => !previousSockets.includes(socket));
    wsRef && previousSockets.push(wsRef);
    vi.advanceTimersByTime(6000);
    const wsRef2 = [...WSMessages.keys()].find(socket => !previousSockets.includes(socket));
    expect(wsRef2).not.toBeUndefined();
    expect(ws.readyState).toBe(1);
  });
  it("does not reconnect when closed before the first heartbeat", () => {
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"));
    vi.advanceTimersByTime(500);
    ws.close();
    vi.advanceTimersByTime(10000);
    expect(ws.readyState).toBe(3);
  });
  it("does not reconnect when closed while waiting for an answer", () => {
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"));
    vi.advanceTimersByTime(1100);
    ws.send("message");
    vi.advanceTimersByTime(1490);
    ws.close(); // the close event comes after the wait has ended
    vi.advanceTimersByTime(10000);
    expect(ws.readyState).toBe(3);
  });
  it("does not reconnect when a message is sent after close()", () => {
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"));
    vi.advanceTimersByTime(10);
    ws.close();
    vi.advanceTimersByTime(2000);
    ws.send("message");
    vi.advanceTimersByTime(10000);
    expect(ws.readyState).toBe(3);
  });
  it("keeps the heartbeat when close() throws", () => {
    const previousSockets = [...WSMessages.keys()];
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"));
    const wsRef = [...WSMessages.keys()].find(socket => !previousSockets.includes(socket))!;
    vi.spyOn(wsRef, "close").mockImplementationOnce(() => {
      throw new Error("invalid close code");
    });
    vi.advanceTimersByTime(1500);
    expect(() => ws.close(1)).toThrow();
    vi.advanceTimersByTime(1000);
    expect(WSMessages.get(wsRef)).toEqual(["ping"]);
    ws.close();
  });
  it("reconnects every time the pong is missing", () => {
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"));
    const onOpen = vi.fn();
    ws.addEventListener("open", onOpen);
    vi.advanceTimersByTime(12000); // every replaced web socket closes 40ms after the new one opens
    expect(onOpen).toHaveBeenCalledTimes(4);
    ws.close();
  });
  it("keeps the heartbeat when a replaced web socket closes late", () => {
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"), { interval: 30 });
    const onOpen = vi.fn();
    ws.addEventListener("open", onOpen);
    vi.advanceTimersByTime(5000);
    expect(onOpen).toHaveBeenCalledTimes(4);
    ws.close();
  });
  it("reconnects on a missing answer again after close() and reconnect()", () => {
    const socket = makeReconnectingWS("ws://localhost:5000");
    const { reconnect } = socket;
    const ws = makeHeartbeatWS(socket);
    for (const reopen of [ws.reconnect, reconnect]) {
      ws.close();
      vi.advanceTimersByTime(2000);
      reopen();
      const onOpen = vi.fn();
      ws.addEventListener("open", onOpen);
      vi.advanceTimersByTime(4000);
      expect(onOpen).toHaveBeenCalledTimes(2);
    }
    ws.close();
    vi.advanceTimersByTime(2000);
    ws.reconnect();
    vi.advanceTimersByTime(10);
    ws.dispatchEvent(new Event("close"));
    ws.send("message");
    vi.advanceTimersByTime(4000);
    expect(ws.readyState).toBe(1);
    ws.close();
  });
  it("waits for the delay when the connection is lost between two heartbeats", () => {
    const ws = makeHeartbeatWS(
      makeReconnectingWS("ws://localhost:5000", undefined, { delay: 10000 }),
    );
    vi.advanceTimersByTime(1500);
    ws.dispatchEvent(new Event("close"));
    vi.advanceTimersByTime(9000);
    expect(ws.readyState).toBe(3);
    ws.close();
  });
  it("ignores an old deadline when a saved reconnect replaces a socket", () => {
    const socket = makeReconnectingWS("ws://localhost:5000");
    const { reconnect } = socket;
    const ws = makeHeartbeatWS(socket, { interval: 1000, wait: 500 });
    const onOpen = vi.fn();
    ws.addEventListener("open", onOpen);
    vi.advanceTimersByTime(20);
    ws.send("subscribe");
    vi.advanceTimersByTime(480);
    reconnect();
    vi.advanceTimersByTime(40); // old deadline at 520, old close at 550
    expect(onOpen).toHaveBeenCalledTimes(2);
    ws.close();
  });
  it("does not reconnect after a close() that was saved before wrapping", () => {
    const socket = makeReconnectingWS("ws://localhost:5000");
    const { close } = socket;
    const ws = makeHeartbeatWS(socket);
    const onOpen = vi.fn();
    ws.addEventListener("open", onOpen);
    vi.advanceTimersByTime(500);
    close();
    vi.advanceTimersByTime(60000);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
  it("does not let the first open timer cancel the replacement's deadline", () => {
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"), {
      interval: 1000,
      wait: 500,
    });
    const onOpen = vi.fn();
    ws.addEventListener("open", onOpen);
    vi.advanceTimersByTime(800);
    ws.close();
    vi.advanceTimersByTime(100);
    ws.reconnect();
    vi.advanceTimersByTime(50);
    ws.send("subscribe");
    vi.advanceTimersByTime(499);
    expect(onOpen).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(11);
    expect(onOpen).toHaveBeenCalledTimes(3);
    ws.close();
  });
  it("does not let the outgoing open timer fire during the next connection", () => {
    const socket = makeReconnectingWS("ws://localhost:5000");
    const { reconnect } = socket;
    const ws = makeHeartbeatWS(socket, { interval: 1000, wait: 500 });
    const onOpen = vi.fn();
    ws.addEventListener("open", onOpen);
    vi.advanceTimersByTime(800);
    reconnect();
    vi.advanceTimersByTime(150);
    ws.send("subscribe");
    vi.advanceTimersByTime(509);
    expect(onOpen).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1);
    expect(onOpen).toHaveBeenCalledTimes(3);
    ws.close();
  });
  it("cancels the first heartbeat immediately on close", () => {
    const count = vi.getTimerCount();
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"));
    vi.advanceTimersByTime(20);
    ws.close();
    vi.advanceTimersByTime(60);
    expect(vi.getTimerCount()).toBe(count);
  });
  it("keeps the original heartbeat schedule through automatic retries", () => {
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"), {
      interval: 30000,
      wait: 5000,
    });
    const onOpen = vi.fn(() => ws.send("subscribe"));
    ws.addEventListener("open", onOpen);
    // Each close arrives before the next socket opens.
    const closeEarly = (event: Event) => {
      const socket = event.target as WebSocket;
      vi.spyOn(socket, "close").mockImplementation(() => {
        setTimeout(() => socket.dispatchEvent(new Event("close")), 1);
      });
    };
    ws.addEventListener("open", closeEarly);
    vi.advanceTimersByTime(60000);
    expect(onOpen).toHaveBeenCalledTimes(6);
    ws.close();
    vi.advanceTimersByTime(100);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("keeps the heartbeat schedule when the server closes before the first ping", () => {
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"), {
      interval: 5000,
      wait: 500,
    });
    const onOpen = vi.fn((event: Event) => {
      const socket = event.target as WebSocket;
      vi.spyOn(socket, "close").mockImplementation(() => {
        setTimeout(() => socket.dispatchEvent(new Event("close")), 1);
      });
      ws.send("subscribe");
    });
    ws.addEventListener("open", onOpen);
    vi.advanceTimersByTime(25);
    ws.dispatchEvent(new Event("close"));
    vi.advanceTimersByTime(6000);
    expect(onOpen).toHaveBeenCalledTimes(5);
    ws.close();
    vi.advanceTimersByTime(100);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("keeps the current behavior when a replaced web socket closes after the new one opens", () => {
    const options = { interval: 5000, wait: 500 };
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"), options);
    const onOpen = vi.fn(() => ws.send("subscribe"));
    ws.addEventListener("open", onOpen);
    vi.advanceTimersByTime(5000);
    expect(onOpen).toHaveBeenCalledTimes(2);
    ws.close();
  });
  it("starts the heartbeat when a message sent on open gets no answer", () => {
    const previousSockets = [...WSMessages.keys()];
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"));
    const wsRef = [...WSMessages.keys()].find(socket => !previousSockets.includes(socket))!;
    ws.addEventListener("open", () => ws.send("subscribe"));
    vi.advanceTimersByTime(2500);
    expect(WSMessages.get(wsRef)).toEqual(["subscribe", "ping"]);
    ws.close();
  });
  it("waits for the answer to a message sent by an earlier open listener", () => {
    const socket = makeReconnectingWS("ws://localhost:5000");
    const onOpen = vi.fn(() => socket.send("subscribe"));
    socket.addEventListener("open", onOpen);
    const ws = makeHeartbeatWS(socket, { interval: 30000 });
    vi.advanceTimersByTime(2000);
    expect(onOpen).toHaveBeenCalledTimes(2);
    ws.close();
  });
  it("sends one heartbeat after close() and reconnect()", () => {
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"));
    vi.advanceTimersByTime(10);
    ws.close();
    vi.advanceTimersByTime(2000);
    const previousSockets = [...WSMessages.keys()];
    ws.reconnect();
    const wsRef = [...WSMessages.keys()].find(socket => !previousSockets.includes(socket))!;
    vi.advanceTimersByTime(2500);
    expect(WSMessages.get(wsRef)).toEqual(["ping"]);
    ws.close();
  });
  it("does not wait for the answer of a replaced web socket", () => {
    const previousSockets = [...WSMessages.keys()];
    const ws = makeHeartbeatWS(makeReconnectingWS("ws://localhost:5000"));
    const wsRef = [...WSMessages.keys()].find(socket => !previousSockets.includes(socket))!;
    vi.spyOn(wsRef, "close").mockImplementation(() => {}); // no close event from a dead connection
    vi.advanceTimersByTime(1100);
    ws.send("message");
    vi.advanceTimersByTime(600);
    const onOpen = vi.fn();
    ws.addEventListener("open", onOpen);
    ws.reconnect();
    vi.advanceTimersByTime(1500);
    expect(onOpen).toHaveBeenCalledTimes(1);
    ws.close();
  });
});

describe("wsMessageIterable", () => {
  it("yields messages in arrival order", async () => {
    const ws = makeWS("ws://localhost:5000");
    vi.advanceTimersByTime(20);
    const iter = wsMessageIterable<string>(ws)[Symbol.asyncIterator]();
    ws.dispatchEvent(new MessageEvent("message", { data: "first" }));
    ws.dispatchEvent(new MessageEvent("message", { data: "second" }));
    expect((await iter.next()).value).toBe("first");
    expect((await iter.next()).value).toBe("second");
    await iter.return?.();
    ws.close();
  });

  it("resolves a pending next() when a message arrives after the await", async () => {
    const ws = makeWS("ws://localhost:5000");
    vi.advanceTimersByTime(20);
    const iter = wsMessageIterable<string>(ws)[Symbol.asyncIterator]();
    const pending = iter.next();
    ws.dispatchEvent(new MessageEvent("message", { data: "late" }));
    const result = await pending;
    expect(result.value).toBe("late");
    expect(result.done).toBe(false);
    await iter.return?.();
    ws.close();
  });

  it("removes the event listener when the iterator is returned", async () => {
    const ws = makeWS("ws://localhost:5000");
    const spy = vi.spyOn(ws, "removeEventListener");
    const iter = wsMessageIterable<string>(ws)[Symbol.asyncIterator]();
    await iter.return?.();
    expect(spy).toHaveBeenCalledWith("message", expect.any(Function));
    ws.close();
  });
});

describe("createWSData", () => {
  it("suspends until the first message arrives", async () => {
    await createRoot(async dispose => {
      const ws = makeWS("ws://localhost:5000");
      vi.advanceTimersByTime(20);
      const data = createWSData<string>(ws);
      ws.dispatchEvent(new MessageEvent("message", { data: "hello" }));
      await resolve(() => data());
      expect(data()).toBe("hello");
      dispose();
    });
  });

  it("applies transform when provided", async () => {
    await createRoot(async dispose => {
      const ws = makeWS("ws://localhost:5000");
      vi.advanceTimersByTime(20);
      const data = createWSData<string, number>(ws, { transform: s => parseInt(s, 10) });
      ws.dispatchEvent(new MessageEvent("message", { data: "42" }));
      await resolve(() => data());
      expect(data()).toBe(42);
      dispose();
    });
  });

  it("updates on each subsequent message", async () => {
    const received: string[] = [];
    await new Promise<void>(done => {
      createRoot(dispose => {
        const ws = makeWS("ws://localhost:5000");
        vi.advanceTimersByTime(20);
        const data = createWSData<string>(ws);
        // Collect values via effect; resolve after two distinct messages arrive
        createEffect(data, val => {
          if (val !== undefined && !received.includes(val)) {
            received.push(val);
            if (received.length === 2) {
              dispose();
              done();
            }
          }
        });
        // Send first message, then second after a microtask so the generator
        // has time to loop back into its await before the second arrives
        ws.dispatchEvent(new MessageEvent("message", { data: "first" }));
        Promise.resolve().then(() => {
          ws.dispatchEvent(new MessageEvent("message", { data: "second" }));
        });
      });
    });
    expect(received).toEqual(["first", "second"]);
  });
});

describe("createWSStore", () => {
  it("applies patch on each incoming message", () =>
    createRoot(dispose => {
      const ws = makeWS("ws://localhost:5000");
      vi.advanceTimersByTime(20);
      const [state] = createWSStore<{ name: string }>(ws, {
        initial: { name: "init" },
        patch(draft, msg) {
          draft.name = msg as string;
        },
      });
      expect(state.name).toBe("init");
      ws.dispatchEvent(new MessageEvent("message", { data: "first" }));
      flush();
      expect(state.name).toBe("first");
      ws.dispatchEvent(new MessageEvent("message", { data: "second" }));
      flush();
      expect(state.name).toBe("second");
      dispose();
    }));

  it("removes the event listener on disposal", () =>
    createRoot(dispose => {
      const ws = makeWS("ws://localhost:5000");
      const spy = vi.spyOn(ws, "removeEventListener");
      createWSStore<Record<string, unknown>>(ws, {
        initial: {},
        patch() {},
      });
      dispose();
      expect(spy).toHaveBeenCalledWith("message", expect.any(Function));
      ws.close();
    }));
});
