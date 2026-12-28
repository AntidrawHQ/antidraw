import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { AppEvent } from "@/shared/app-events";
import { appEvents } from "@/main/lib/app-events";

// The one stream of what changed, for the whole window: every workspace's
// news, each named (shared/app-events). Something new to tell the window is
// another event here, not another stream. Nothing to resume: main keeps no
// list of missed news, and the `stream.ready` sent on every open has the window
// reload what it shows.
export const eventController = new Hono();

eventController.get("/", (ctx) =>
  streamSSE(ctx, async (stream) => {
    const send = (event: AppEvent) => {
      void stream.writeSSE({ data: JSON.stringify(event) });
    };
    // Attached before `stream.ready`, so nothing falls between the two.
    appEvents.on("event", send);
    try {
      send({ type: "stream.ready" });
      // Until the window leaves. Both hooks, as /chat/:id/stream explains:
      // under Electron's protocol.handle only onAbort fires; elsewhere
      // (tests, a remote server) the request signal does.
      await new Promise<void>((resolve) => {
        const { signal } = ctx.req.raw;
        if (stream.aborted || stream.closed || signal.aborted) return resolve();
        stream.onAbort(resolve);
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
    } finally {
      appEvents.off("event", send);
    }
  }),
);
