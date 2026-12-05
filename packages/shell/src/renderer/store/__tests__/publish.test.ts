import fc from "fast-check";
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";
import type { PublishStreamEvent } from "@/main/api";

// A publish run in the store, with main's stream faked: what the store holds
// as the events come, how often it changes for a build's burst of lines, and
// what a run that loses its stream, or a watcher that throws, comes to.

const api = vi.hoisted(() => ({ publishWorkspace: vi.fn() }));
vi.mock("@/renderer/lib/api", () => api);

const { LOG_BATCH_MS, beginPublish, runPublish, usePublishStore } = await import("../publish");

const SITE = { name: "Paper Shaders", url: null };
const run = () => usePublishStore.getState().runs.w1!;
const lines = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i): PublishStreamEvent => ({ type: "log", line: `dist/assets/chunk-${from + i}.js` }));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** main's stream: what it says, and a `wait` wherever it goes quiet for longer than lines are held. */
const says = (...script: (PublishStreamEvent | "wait" | Error)[]) =>
  api.publishWorkspace.mockImplementation(async function* () {
    for (const next of script) {
      if (next === "wait") await wait(LOG_BATCH_MS + 20);
      else if (next instanceof Error) throw next;
      else yield next;
    }
  });

/** Each change to the run while `fn` runs: its step and its log, as `first..last (count)`. */
const changes = async (fn: () => Promise<unknown>) => {
  const seen: string[] = [];
  const stop = usePublishStore.subscribe(() => {
    const { step, log, failure } = run();
    const shown = log.length ? `${log[0]}..${log.at(-1)} (${log.length})` : "no lines";
    seen.push(`${failure ? `${failure.step} failed` : step}: ${shown}`);
  });
  try {
    return { ended: await fn(), seen };
  } finally {
    stop();
  }
};

let errors: MockInstance<typeof console.error>;
beforeEach(() => {
  api.publishWorkspace.mockReset();
  usePublishStore.setState({ runs: {} });
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it("shows a burst of the build's lines in one change, in order, and keeps the last 500", async () => {
  says({ type: "step", step: "build" }, ...lines(0, 700), "wait", ...lines(700, 703), "wait", { type: "done", url: "https://antidraw.com/s/a" });
  const id = beginPublish("w1", SITE);

  expect(await changes(() => runPublish("w1", id))).toEqual({
    ended: "done",
    seen: [
      "build: no lines",
      "build: dist/assets/chunk-200.js..dist/assets/chunk-699.js (500)",
      "build: dist/assets/chunk-203.js..dist/assets/chunk-702.js (500)",
      "done: dist/assets/chunk-203.js..dist/assets/chunk-702.js (500)",
    ],
  });
});

it("shows the lines before a step, the link or a failure ahead of it, without waiting", async () => {
  says(
    { type: "step", step: "build" },
    ...lines(0, 3),
    { type: "meta", step: "build", text: "3.1s" },
    ...lines(3, 5),
    { type: "step", step: "upload" },
    ...lines(5, 6),
    { type: "error", code: "UPLOAD_FAILED", message: "Couldn't upload the site" },
  );
  const id = beginPublish("w1", SITE);

  expect(await changes(() => runPublish("w1", id))).toEqual({
    ended: "failed",
    seen: [
      "build: no lines",
      "build: dist/assets/chunk-0.js..dist/assets/chunk-2.js (3)",
      "build: dist/assets/chunk-0.js..dist/assets/chunk-2.js (3)", // its time
      "build: dist/assets/chunk-0.js..dist/assets/chunk-4.js (5)",
      "upload: no lines",
      "upload: dist/assets/chunk-5.js..dist/assets/chunk-5.js (1)",
      "upload failed: dist/assets/chunk-5.js..dist/assets/chunk-5.js (1)",
    ],
  });
});

it("shows a build's lines as it prints them, when it prints faster than lines are held, not only once it stops", async () => {
  vi.useFakeTimers();
  try {
    // A line every 30ms: the lines show 50ms after the first held, not 50ms after the last.
    api.publishWorkspace.mockImplementation(async function* () {
      yield { type: "step", step: "build" } satisfies PublishStreamEvent;
      for (const line of lines(0, 8)) {
        yield line;
        await vi.advanceTimersByTimeAsync(30);
      }
      yield { type: "done", url: "https://antidraw.com/s/a" } satisfies PublishStreamEvent;
    });
    const id = beginPublish("w1", SITE);

    expect(await changes(() => runPublish("w1", id))).toEqual({
      ended: "done",
      seen: [
        "build: no lines",
        "build: dist/assets/chunk-0.js..dist/assets/chunk-1.js (2)",
        "build: dist/assets/chunk-0.js..dist/assets/chunk-3.js (4)",
        "build: dist/assets/chunk-0.js..dist/assets/chunk-5.js (6)",
        "build: dist/assets/chunk-0.js..dist/assets/chunk-7.js (8)",
        "done: dist/assets/chunk-0.js..dist/assets/chunk-7.js (8)",
      ],
    });
  } finally {
    vi.useRealTimers();
  }
});

it("says it lost touch when the stream fails or stops early, with the lines it had", async () => {
  const lost = async (...end: Error[]) => {
    says({ type: "step", step: "build" }, ...lines(0, 2), ...end);
    const id = beginPublish("w1", SITE);
    const ended = await runPublish("w1", id);
    return { ended, failure: run().failure, log: run().log.length };
  };
  const failure = { kind: "SERVER_ERROR", step: "build", message: "Lost touch with the publish before it finished. Try again." };

  expect({ failed: await lost(new Error("network error")), stopped: await lost() }).toEqual({
    failed: { ended: "failed", failure, log: 2 },
    stopped: { ended: "failed", failure, log: 2 },
  });
});

it("carries on to the link when a watcher of the store throws on a change: that isn't the stream failing", async () => {
  says({ type: "step", step: "build" }, ...lines(0, 60), "wait", ...lines(60, 61), { type: "step", step: "live" }, { type: "done", url: "https://antidraw.com/s/a" });
  const id = beginPublish("w1", SITE);
  // As React does from a store's change, when it refuses a render.
  const stop = usePublishStore.subscribe(() => {
    throw new Error("Maximum update depth exceeded");
  });
  const ended = await runPublish("w1", id).finally(stop);

  expect({ ended, step: run().step, url: run().site.url, failure: run().failure, said: [...new Set(errors.mock.calls.map((call) => call[0]))] }).toEqual({
    ended: "done",
    step: "done",
    url: "https://antidraw.com/s/a",
    failure: undefined,
    said: ["Couldn't show the publish as it goes:"],
  });
});

it("drops the lines of a run that's been replaced", async () => {
  let second = 0;
  api.publishWorkspace.mockImplementationOnce(async function* () {
    yield* [{ type: "step", step: "build" }, ...lines(0, 3)] satisfies PublishStreamEvent[];
    second = beginPublish("w1", SITE); // Try again, say
    yield* lines(3, 6);
  });
  const ended = await runPublish("w1", beginPublish("w1", SITE));
  await wait(LOG_BATCH_MS + 20);

  expect({ ended, run: [run().id === second, run().step, run().log] }).toEqual({ ended: "replaced", run: [true, "account", []] });
});

// Events as a build and an upload send them, in any order, and where main goes quiet.
const said = fc.array(
  fc.oneof(
    { weight: 6, arbitrary: fc.string({ maxLength: 8 }).map((line): PublishStreamEvent => ({ type: "log", line })) },
    { weight: 2, arbitrary: fc.constantFrom(...(["runtime", "build", "upload", "live"] as const)).map((step): PublishStreamEvent => ({ type: "step", step })) },
    { weight: 1, arbitrary: fc.string({ maxLength: 8 }).map((text): PublishStreamEvent => ({ type: "meta", step: "build", text })) },
    { weight: 2, arbitrary: fc.constant("quiet" as const) },
  ),
  { maxLength: 40 },
);

it("shows, at every change, what main had said up to some point, never going back, and all of it in the end", async () => {
  vi.useFakeTimers();
  try {
    await fc.assert(
      fc.asyncProperty(said, async (script) => {
        const events = script.filter((next) => next !== "quiet");
        // The step and the log after each event, taken one at a time.
        const after = [JSON.stringify({ step: "account", log: [] })];
        let step = "account";
        let log: string[] = [];
        for (const event of events) {
          if (event.type === "step") [step, log] = [event.step, []];
          if (event.type === "log") log = [...log, event.line];
          after.push(JSON.stringify({ step, log }));
        }

        api.publishWorkspace.mockImplementation(async function* () {
          for (const next of script) {
            if (next === "quiet") await vi.advanceTimersByTimeAsync(LOG_BATCH_MS);
            else yield next;
          }
        });
        usePublishStore.setState({ runs: {} });
        const id = beginPublish("w1", SITE);
        // Taken as they come and checked after: an expect thrown from a
        // watcher of the store is one the run catches and carries on from.
        const shown: string[] = [];
        const stop = usePublishStore.subscribe(() => shown.push(JSON.stringify({ step: run().step, log: run().log })));
        await runPublish("w1", id).finally(stop);

        let at = 0;
        for (const now of shown) {
          const next = after.indexOf(now, at);
          expect(next, `${now}, after ${after[at]}`).toBeGreaterThanOrEqual(0);
          at = next;
        }
        expect({ step: run().step, log: run().log }).toEqual(JSON.parse(after.at(-1)!));
      }),
      { numRuns: 200 },
    );
  } finally {
    vi.useRealTimers();
  }
});
