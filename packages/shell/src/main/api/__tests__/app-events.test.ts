import "./e2e-env"; // must stay the first import — see e2e-env.ts
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { app } from "@/main/api";
import { workspaces } from "@/main/api/models/workspace.model";
import { getComponentSource, startComponentWatcher, stopComponentWatcher } from "@/main/api/services/component.service";
import { listFrames } from "@/main/api/services/frames.service";
import { db } from "@/main/db";
import { announce, appEvents } from "@/main/lib/app-events";
import type { AppEvent } from "@/shared/app-events";
import { connectWindow } from "./window-connection";
import { withAppKey } from "./with-app-key";

// The one event stream, from a file on disk to the window's list: the real
// route, watcher and client, with only Electron's protocol left out.

const workspaceId = crypto.randomUUID();
const dir = path.join(process.env.ANTIDRAW_ROOT!, "workspaces", workspaceId, "source/src/components/user-components");
const add = (name: string) => writeFileSync(path.join(dir, `${name}.tsx`), `// ${name}\n`);

const connection = connectWindow();
const { watchAppEvents } = await import("@/renderer/lib/api");
const { onAppEvent } = await import("@/renderer/lib/app-events");
const { queryKeys } = await import("@/renderer/lib/query-keys");

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../db/drizzle", import.meta.url)) });
  await db.insert(workspaces).values({ id: workspaceId, name: "w" });
});
let stop = () => {};
beforeEach(() => {
  connection.up();
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
});
afterEach(async () => {
  stop();
  await stopComponentWatcher(workspaceId);
});

// The canvas's list of frames, as the window keeps it.
const openWindow = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const queryKey = queryKeys.frames.byWorkspace(workspaceId);
  const list = new QueryObserver(queryClient, {
    queryKey,
    queryFn: async () => (await listFrames(workspaceId))._unsafeUnwrap(),
  });
  const unsubscribe = list.subscribe(() => {});
  const events: AppEvent[] = [];
  const stopWatching = watchAppEvents((event) => {
    events.push(event);
    onAppEvent(queryClient, event);
  });
  stop = () => {
    stopWatching();
    unsubscribe();
  };
  return { events, frames: () => list.getCurrentResult().data?.map((c) => c.name).sort() };
};
const until = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 20 });

test("a frame added on disk shows, and an edit to it is only an edit", async () => {
  add("Card");
  const { events, frames } = openWindow();
  await until(() => expect(events).toContainEqual({ type: "stream.ready" }));
  await startComponentWatcher(workspaceId);
  await until(() => expect(events.at(-1)).toEqual({ type: "frames.changed", workspaceId }));

  add("Menu");
  await until(() => expect(frames()).toEqual(["Card", "Menu"]));

  events.length = 0;
  writeFileSync(path.join(dir, "Card.tsx"), "// Card, edited\n");
  await until(() => expect(events).toEqual([{ type: "source.changed", workspaceId }]));
});

test("a frame added before the watcher starts shows once it has", async () => {
  add("Card");
  const { events, frames } = openWindow();
  await until(() => expect(events).toContainEqual({ type: "stream.ready" }));
  await until(() => expect(frames()).toEqual(["Card"]));
  add("Menu");
  await startComponentWatcher(workspaceId);
  await until(() => expect(frames()).toEqual(["Card", "Menu"]));
});

test("a frame added while the stream is down shows when it's back", async () => {
  add("Card");
  const { events, frames } = openWindow();
  await until(() => expect(frames()).toEqual(["Card"]));
  await until(() => expect(events).toEqual([{ type: "stream.ready" }]));

  connection.down();
  await until(() => expect(appEvents.listenerCount("event")).toBe(0));
  // Its news goes to nobody.
  add("Menu");
  announce({ type: "frames.changed", workspaceId });
  expect(frames()).toEqual(["Card"]);

  connection.up();
  await until(() => expect(frames()).toEqual(["Card", "Menu"]));
  expect(events).toEqual([{ type: "stream.ready" }, { type: "stream.ready" }]);
});

test("the source in the Code panel follows its file: edited, gone (its last code stays) and back", async () => {
  add("Card");
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const panel = new QueryObserver(queryClient, {
    queryKey: queryKeys.userComponents.source(workspaceId, "Card"),
    queryFn: async () => (await getComponentSource(workspaceId, "Card"))._unsafeUnwrap().source,
  });
  const unsubscribe = panel.subscribe(() => {});
  const events: AppEvent[] = [];
  const stopWatching = watchAppEvents((event) => {
    events.push(event);
    onAppEvent(queryClient, event);
  });
  stop = () => {
    stopWatching();
    unsubscribe();
  };
  await until(() => expect(events).toEqual([{ type: "stream.ready" }]));
  await startComponentWatcher(workspaceId);
  await until(() => expect(events.at(-1)).toEqual({ type: "frames.changed", workspaceId }));
  await until(() => expect(panel.getCurrentResult()).toMatchObject({ data: "// Card\n", isFetching: false }));

  writeFileSync(path.join(dir, "Card.tsx"), "// Card, edited\n");
  await until(() => expect(panel.getCurrentResult().data).toBe("// Card, edited\n"));
  rmSync(path.join(dir, "Card.tsx"));
  await until(() => expect(panel.getCurrentResult()).toMatchObject({ data: "// Card, edited\n", isError: true }));
  add("Card");
  await until(() => expect(panel.getCurrentResult()).toMatchObject({ data: "// Card\n", isError: false }));
});

// Both ways a window leaves: the request's signal, and the body cancelled,
// which is all Electron's protocol.handle passes on.
test.each(["signal", "body"])("opening and closing it 50 times leaves no listeners (%s)", async (way) => {
  for (let i = 0; i < 50; i++) {
    const abort = new AbortController();
    const res = await app.request("/api/events", withAppKey(way === "signal" ? { signal: abort.signal } : {}));
    const reader = res.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: {"type":"stream.ready"}\n\n');
    expect(appEvents.listenerCount("event")).toBe(1);
    if (way === "signal") abort.abort();
    else await reader.cancel();
    await until(() => expect(appEvents.listenerCount("event")).toBe(0));
  }
});
