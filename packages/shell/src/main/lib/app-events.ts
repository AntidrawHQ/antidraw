import { EventEmitter } from "node:events";
import type { AppEvent } from "@/shared/app-events";

// What changed in main, for the window's event stream (event.controller).
export const appEvents = new EventEmitter<{ event: [AppEvent] }>();

// `ready` isn't news: each stream says its own as it opens.
export const announce = (event: Exclude<AppEvent, { type: "ready" }>) => {
  appEvents.emit("event", event);
};
