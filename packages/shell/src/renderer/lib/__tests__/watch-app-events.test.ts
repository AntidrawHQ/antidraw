// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AppEvent } from "@/shared/app-events";

// watchAppEvents over the real fetch-event-source, with main's stream faked
// at fetch: when it connects again, and that it's only ever on one stream.

(window as { electronAPI?: unknown }).electronAPI = { appKey: "the-app-key" };
const { watchAppEvents } = await import("../api");

const ready: AppEvent = { type: "stream.ready" };
const changed: AppEvent = { type: "comments.changed", workspaceId: "w" };

type Stream = { say: (event: AppEvent) => void; end: () => void; fail: () => void; open: boolean };
let streams: Stream[];
/** How the next connections go: "refused" and "500" never get a stream. */
let answer: "stream" | "refused" | "500";
let tries: number;
let stop = () => {};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  streams = [];
  answer = "stream";
  tries = 0;
  vi.spyOn(window, "fetch").mockImplementation(async (_url, init) => {
    tries++;
    if (answer === "refused") throw new TypeError("Failed to fetch");
    if (answer === "500") return new Response("{}", { status: 500 });
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const stream: Stream = {
      open: true,
      say: (event) => body.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`)),
      end: () => ((stream.open = false), body.close()),
      fail: () => ((stream.open = false), body.error(new TypeError("network error"))),
    };
    streams.push(stream);
    init!.signal!.addEventListener("abort", () => {
      if (stream.open) body.error(new DOMException("Aborted", "AbortError"));
      stream.open = false;
    });
    return new Response(new ReadableStream({ start: (controller) => void (body = controller) }), {
      headers: { "content-type": "text/event-stream" },
    });
  });
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pass = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms);
  await new Promise((resolve) => setImmediate(resolve));
};
const watch = async (onEvent: (event: AppEvent) => void = () => {}) => {
  stop = watchAppEvents(onEvent);
  await pass();
};
/** How long, to the half second, until it tries again. */
const wait = async () => {
  const before = tries;
  for (let ms = 0; ms < 60_000; ms += 500) {
    if (tries > before) return ms;
    await pass(500);
  }
  return null;
};

test.each(["end", "fail"] as const)("a stream that's %sed connects again, once, after a second", async (how) => {
  const heard: AppEvent[] = [];
  await watch((event) => heard.push(event));
  for (const n of [1, 2, 3]) {
    streams.at(-1)!.say(ready);
    await pass();
    streams.at(-1)![how]();
    await pass();
    expect(await wait()).toBe(1000);
    expect([tries, streams.filter((s) => s.open).length]).toEqual([n + 1, 1]);
  }
  expect(heard).toEqual([ready, ready, ready]);
});

test.each(["refused", "500"] as const)("a connection %s waits twice as long each time, to 30s, until one's heard from", async (how) => {
  answer = how;
  await watch();
  const waits = [];
  for (let i = 0; i < 7; i++) waits.push(await wait());
  expect(waits).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]);

  answer = "stream";
  expect(await wait()).toBe(30_000);
  streams[0]!.say(ready);
  await pass();
  streams[0]!.end();
  await pass();
  expect(await wait()).toBe(1000);
});

test("stopped before the answer, on the stream, or between tries, it's closed for good", async () => {
  stop = watchAppEvents(() => {});
  stop();
  await pass(60_000);
  expect([tries, streams.filter((s) => s.open).length]).toEqual([1, 0]);

  await watch();
  expect(streams.at(-1)!.open).toBe(true);
  stop();
  expect(streams.at(-1)!.open).toBe(false);
  await pass(60_000);
  expect(tries).toBe(2);

  await watch();
  streams.at(-1)!.end();
  await pass();
  stop();
  await pass(60_000);
  expect(tries).toBe(3);
});

test("a hidden window keeps its stream", async () => {
  await watch();
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await pass(60_000);
  expect([tries, streams[0]!.open]).toEqual([1, true]);
});

test("news that fails to be handled leaves one stream, and the next is heard", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const heard: AppEvent[] = [];
  await watch((event) => {
    if (event.type === "comments.changed" && !heard.length) {
      heard.push(event);
      throw new Error("a bug");
    }
    heard.push(event);
  });
  streams[0]!.say(changed);
  await pass(60_000);
  expect(streams.filter((s) => s.open)).toHaveLength(1);
  streams.at(-1)!.say(ready);
  await pass();
  expect(heard).toEqual([changed, ready]);
});
