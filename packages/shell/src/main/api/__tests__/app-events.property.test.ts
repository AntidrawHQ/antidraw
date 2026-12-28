import "./e2e-env"; // must stay the first import — see e2e-env.ts
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import fc from "fast-check";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { announce, appEvents } from "@/main/lib/app-events";
import { connectWindow } from "./window-connection";

// Whatever mix of frames coming and going, dropped connections and slow
// loads, once it all settles the window shows the frames main has.

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());

const workspaceId = crypto.randomUUID();
const connection = connectWindow();
const { watchAppEvents } = await import("@/renderer/lib/api");
const { onAppEvent } = await import("@/renderer/lib/app-events");
const { queryKeys } = await import("@/renderer/lib/query-keys");

const pass = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await new Promise((resolve) => setImmediate(resolve));
};
// Past the longest wait between two tries to reconnect, and a load.
const settle = async () => {
  for (let i = 0; i < 10; i++) await pass(4000);
};

const name = fc.constantFrom("A", "B", "C");
const step = fc.oneof(
  fc.record({ do: fc.constant("add" as const), name }),
  fc.record({ do: fc.constant("remove" as const), name }),
  fc.record({ do: fc.constant("down" as const) }),
  fc.record({ do: fc.constant("up" as const) }),
  fc.record({ do: fc.constant("wait" as const), ms: fc.integer({ min: 0, max: 3000 }) }),
);

test("the window always ends up with main's frames", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(step, { maxLength: 20 }), fc.integer({ min: 0, max: 200 }), async (steps, loadMs) => {
      connection.up();
      const disk = new Set<string>();
      const queryClient = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false, networkMode: "always" } },
      });
      const list = new QueryObserver(queryClient, {
        queryKey: queryKeys.userComponents.byWorkspace(workspaceId),
        // Read now, answered later: by then it can be out of date.
        queryFn: async () => {
          const frames = [...disk].sort();
          await new Promise((resolve) => setTimeout(resolve, loadMs));
          return frames;
        },
      });
      const unsubscribe = list.subscribe(() => {});
      const stop = watchAppEvents((event) => onAppEvent(queryClient, event));
      try {
        for (const s of steps) {
          if (s.do === "down") connection.down();
          else if (s.do === "up") connection.up();
          else if (s.do === "wait") await pass(s.ms);
          else {
            if (s.do === "add") disk.add(s.name);
            else disk.delete(s.name);
            announce({ type: "frames.changed", workspaceId });
          }
        }
        connection.up();
        await settle();
        expect(list.getCurrentResult().data).toEqual([...disk].sort());
        expect(appEvents.listenerCount("event")).toBe(1);
      } finally {
        stop();
        unsubscribe();
        queryClient.clear();
        await pass(0);
      }
      expect(appEvents.listenerCount("event")).toBe(0);
    }),
    { numRuns: 200 },
  );
});
