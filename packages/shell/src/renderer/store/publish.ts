import { create } from "zustand";
import type { PublishStreamEvent } from "@/main/api";
import { publishWorkspace } from "@/renderer/lib/api";
import type { Failure, PublishState, StepKey } from "@/renderer/components/publish/shared";

// Each workspace's publish, from the account check to the link or a failure,
// as the publish panel shows it. Kept here rather than in PublishButton, so
// a run outlives the panel and the button. No run means the confirm view.

/**
 * A run is never on the confirm view; `id` tells a newer run from an older one.
 * `heardAt`: when it last changed, which says how long it's been quiet.
 */
export type PublishRun = PublishState & { step: StepKey | "done"; id: number; heardAt: number };

type PublishStore = {
  runs: Record<string, PublishRun>;
};

export const usePublishStore = create<PublishStore>(() => ({ runs: {} }));

// The build's output can run long; the panel only needs its end.
const MAX_LOG_LINES = 500;

// How long the build's lines wait to be shown together. vite prints a line
// for each file it writes, hundreds at once: one change to the store, and so
// one render, for each of them is more than the panel can show or React will
// take.
export const LOG_BATCH_MS = 50;

let lastId = 0;

const runOf = (workspaceId: string) => usePublishStore.getState().runs[workspaceId];

/** Changes the run, if it's still the one `id` started. */
const patch = (workspaceId: string, id: number, change: (run: PublishRun) => Partial<PublishRun>) =>
  usePublishStore.setState((s) => {
    const run = s.runs[workspaceId];
    if (run?.id !== id) return s;
    return { runs: { ...s.runs, [workspaceId]: { ...run, ...change(run), heardAt: Date.now() } } };
  });

export const isCurrentRun = (workspaceId: string, id: number) => runOf(workspaceId)?.id === id;

/** Running: started, and neither live nor failed. */
export const isRunning = (run: PublishRun | undefined) => !!run && run.step !== "done" && !run.failure;

/** Starts a run at the account check, replacing any before it. Answers its id. */
export const beginPublish = (workspaceId: string, site: PublishState["site"]) => {
  const id = ++lastId;
  usePublishStore.setState((s) => ({
    runs: { ...s.runs, [workspaceId]: { id, site, step: "account", meta: {}, log: [], heardAt: Date.now() } },
  }));
  return id;
};

/** Back to the confirm view. */
export const clearPublish = (workspaceId: string) =>
  usePublishStore.setState((s) => {
    if (!s.runs[workspaceId]) return s;
    const { [workspaceId]: _, ...runs } = s.runs;
    return { runs };
  });

export const setPublishMeta = (workspaceId: string, id: number, step: StepKey, text: string) =>
  patch(workspaceId, id, (run) => ({ meta: { ...run.meta, [step]: text } }));

/** The step the run is on, failed. */
const failed = (failure: Omit<Failure, "step">) => (run: PublishRun) => ({
  failure: { ...failure, step: run.step === "done" ? ("live" as const) : run.step },
});

/** Fails the step the run is on. */
export const failPublish = (workspaceId: string, id: number, failure: Omit<Failure, "step">) =>
  patch(workspaceId, id, failed(failure));

export const setSentToAgent = (workspaceId: string, id: number, sent: boolean) =>
  patch(workspaceId, id, () => ({ sentToClaude: sent }));

/** main's events for a publish. A stream that fails ends there, as one that stops early does. */
async function* untilLost(events: AsyncIterable<PublishStreamEvent>) {
  try {
    yield* events;
  } catch (error) {
    console.error("Publish stream failed:", error);
  }
}

/**
 * Runs main's publish for a begun run, as it goes. Resolves to how it ended:
 * live, failed (the run says why), signed out (for the sign-in panel), or
 * replaced by a newer run.
 */
export const runPublish = async (workspaceId: string, id: number) => {
  // The store has a change before those watching it hear of it, so one of
  // them throwing (React, refusing a render) loses a render and not the run:
  // main is still publishing, and the stream still says how that goes.
  const change = (how: (run: PublishRun) => Partial<PublishRun>) => {
    try {
      patch(workspaceId, id, how);
    } catch (error) {
      console.error("Couldn't show the publish as it goes:", error);
    }
  };

  // The build's lines since the last ones shown (LOG_BATCH_MS).
  let lines: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const showLines = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!lines.length) return;
    const batch = lines;
    lines = [];
    change((run) => ({ log: [...run.log, ...batch].slice(-MAX_LOG_LINES) }));
  };

  try {
    for await (const event of untilLost(publishWorkspace(workspaceId))) {
      if (!isCurrentRun(workspaceId, id)) return "replaced" as const;
      if (event.type === "log") {
        lines.push(event.line);
        timer ??= setTimeout(showLines, LOG_BATCH_MS);
        continue;
      }
      // Whatever else it says comes after the lines before it.
      showLines();
      switch (event.type) {
        case "step":
          change(() => ({ step: event.step, log: [], failure: undefined }));
          break;
        case "meta":
          change((run) => ({ meta: { ...run.meta, [event.step]: event.text } }));
          break;
        case "upload": {
          const { done, total, unchanged, file } = event;
          change(() => ({ upload: { done, total, unchanged, file } }));
          break;
        }
        case "done":
          change((run) => ({
            // A site the server no longer had was replaced: a new link.
            site: { ...run.site, url: event.url, republish: !!run.site.url && run.site.url === event.url },
            step: "done",
            upload: undefined,
          }));
          return "done" as const;
        case "error": {
          // Kept as the run's failure, for the button that's showing it to
          // take to sign-in (PublishButton): not necessarily the one that
          // started it, since a workspace switch remounts the button.
          if (event.code === "SIGNED_OUT") {
            change(failed({ kind: "SIGNED_OUT", message: event.message }));
            return "signed-out" as const;
          }
          // The first line says what failed; the rest is the build's error.
          const [message = "", ...detail] = event.message.split("\n");
          change(failed({ kind: event.code, message, detail: detail.join("\n") || undefined }));
          return "failed" as const;
        }
      }
    }
    // The stream ended, or failed, without saying how the publish did.
    if (!isCurrentRun(workspaceId, id)) return "replaced" as const;
    showLines();
    change(failed({ kind: "SERVER_ERROR", message: "Lost touch with the publish before it finished. Try again." }));
    return "failed" as const;
  } finally {
    clearTimeout(timer);
  }
};
