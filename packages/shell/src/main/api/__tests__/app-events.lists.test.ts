import "./e2e-env"; // must stay the first import — see e2e-env.ts
import { fileURLToPath } from "node:url";
import { QueryClient, QueryObserver, type QueryKey } from "@tanstack/react-query";
import { migrate } from "drizzle-orm/libsql/migrator";
import fc from "fast-check";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { ElementInfo } from "@/agent/protocol";
import { addComment, completeCommentOutside, listComments } from "@/main/api/services/comment.service";
import { listEdits, markEditsWritten, putEdit, removeEdits, type EditInput } from "@/main/api/services/edit.service";
import { workspaces } from "@/main/api/models/workspace.model";
import { db } from "@/main/db";
import { appEvents } from "@/main/lib/app-events";
import type { Style } from "@/shared/design";
import { commentRev } from "@/shared/utils/canvas-comments";
import { editRev, type EditList } from "@/shared/utils/canvas-edits";
import { connectWindow } from "./window-connection";

// The comments and the design edits, from main's services to the window's
// lists over the one event stream: the real services, route and client. The
// lists are read straight from the services, as late as a test says.

const MIGRATIONS = fileURLToPath(new URL("../../db/drizzle", import.meta.url));

const connection = connectWindow();
// A request's answer: read when it's made, heard `lateBy` ms after.
let lateBy = 0;
const late = async <T>(value: T | Promise<T>) => {
  const read = structuredClone(await value);
  if (lateBy) await new Promise((resolve) => setTimeout(resolve, lateBy));
  return read;
};
vi.mock("@/renderer/lib/api", async (original) => {
  const { ok } = await import("neverthrow");
  return {
    ...(await original<typeof import("@/renderer/lib/api")>()),
    // It reaches main, then is answered.
    putEdit: async (id: string, input: EditInput) => {
      await late(null);
      return ok(await late(putEdit(id, input)._unsafeUnwrap()));
    },
    // It reaches main at once: ahead of any edit it's sent alongside.
    removeEdits: async (id: string) => ok(await late(removeEdits(id)._unsafeUnwrap())),
  };
});
const { watchAppEvents } = await import("@/renderer/lib/api");
const { onAppEvent } = await import("@/renderer/lib/app-events");
const { editsOnTheirWay, editsSettled, resetEdits, saveEdit } = await import("@/renderer/lib/edit-ops");
const { queryKeys } = await import("@/renderer/lib/query-keys");

beforeAll(() => migrate(db, { migrationsFolder: MIGRATIONS }));

const close: (() => void)[] = [];
const closeAll = () => close.splice(0).forEach((f) => f());
afterEach(() => {
  closeAll();
  lateBy = 0;
  connection.up();
  vi.useRealTimers();
});

const openWindow = <T>(queryKey: QueryKey, read: () => T | Promise<T>) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false, networkMode: "always" } },
  });
  const list = new QueryObserver(queryClient, { queryKey, queryFn: () => late(read()) });
  close.push(
    list.subscribe(() => {}),
    watchAppEvents((event) => onAppEvent(queryClient, event)),
    () => queryClient.clear(),
  );
  return { queryClient, shown: () => queryClient.getQueryData<T>(queryKey) };
};
const until = (check: () => void) => vi.waitFor(check, { timeout: 3000, interval: 5 });

/* ── Comments ──────────────────────────────────────────────────────────── */

const newWorkspace = async () => {
  const id = crypto.randomUUID();
  await db.insert(workspaces).values({ id, name: "w" });
  return id;
};
const comment = async (ws: string, text: string) =>
  (await addComment(ws, { componentName: "Card", x: 0, y: 0, text, element: null }))._unsafeUnwrap();
const openComments = (ws: string) => {
  const { shown } = openWindow(queryKeys.comments.byWorkspace(ws), async () => (await listComments(ws))._unsafeUnwrap());
  return () => shown()?.comments.map((c) => [c.text, c.state]);
};

test("a comment an outside agent closes shows closed, and one from another window shows up", async () => {
  const ws = await newWorkspace();
  const pop = await comment(ws, "Make it pop");
  const shown = openComments(ws);
  await until(() => expect(shown()).toEqual([["Make it pop", "draft"]]));

  (await completeCommentOutside(ws, pop.id, commentRev(pop), "Bolder"))._unsafeUnwrap();
  await until(() => expect(shown()).toEqual([["Make it pop", "done"]]));
  await comment(ws, "Now less");
  await until(() => expect(shown()).toEqual([["Make it pop", "done"], ["Now less", "draft"]]));
});

test("a comment left during the list's first load shows", async () => {
  const ws = await newWorkspace();
  lateBy = 100;
  const shown = openComments(ws);
  await until(() => expect(appEvents.listenerCount("event")).toBe(1));
  // The stream's own reload is under way, and has read the empty list.
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(shown()).toBeUndefined();
  await comment(ws, "Make it pop");
  await until(() => expect(shown()).toEqual([["Make it pop", "draft"]]));
});

test("a comment left while the stream is down shows when it's back", async () => {
  const ws = await newWorkspace();
  const shown = openComments(ws);
  await until(() => expect(shown()).toEqual([]));
  await until(() => expect(appEvents.listenerCount("event")).toBe(1));
  connection.down();
  await until(() => expect(appEvents.listenerCount("event")).toBe(0));
  await comment(ws, "Make it pop");
  expect(shown()).toEqual([]);
  connection.up();
  await until(() => expect(shown()).toEqual([["Make it pop", "draft"]]));
});

/* ── Design edits ──────────────────────────────────────────────────────── */

const base = { gap: 0 } as Style;
const ELEMENTS = ["L0", "L1"];
const input = (loc: string, gap: number): EditInput => ({
  componentName: "Card",
  element: { ref: { loc, index: 0, path: [0], tag: "div" } } as ElementInfo,
  name: "div",
  text: false,
  base,
  now: { ...base, gap },
  seen: null,
});
const gaps = (list: EditList | undefined) => list && Object.fromEntries(list.edits.map((e) => [e.element.ref.loc, e.now.gap]));

// The property below can't get here: its edits are all made in the window,
// whose list then has them before main has anything to say.
test("an edit written into the code during the list's first load goes", async () => {
  const ws = crypto.randomUUID();
  const edit = putEdit(ws, input("L0", 2))._unsafeUnwrap()!;
  lateBy = 100;
  const { shown } = openWindow(queryKeys.edits.byWorkspace(ws), () => listEdits(ws)._unsafeUnwrap());
  await until(() => expect(appEvents.listenerCount("event")).toBe(1));
  // The stream's own reload is under way, and has read the edit.
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(shown()).toBeUndefined();
  markEditsWritten(ws, [{ id: edit.id, rev: editRev(edit) }])._unsafeUnwrap();
  await until(() => expect(gaps(shown())).toEqual({}));
});

test("news of one workspace's edits doesn't wait for another's write", async () => {
  const [here, there] = [crypto.randomUUID(), crypto.randomUUID()];
  const edit = putEdit(here, input("L0", 2))._unsafeUnwrap()!;
  const { queryClient, shown } = openWindow(queryKeys.edits.byWorkspace(here), () => listEdits(here)._unsafeUnwrap());
  await until(() => expect(gaps(shown())).toEqual({ L0: 2 }));
  await until(() => expect(appEvents.listenerCount("event")).toBe(1));

  // The other's write takes its time; the list here is read at once.
  lateBy = 500;
  saveEdit(queryClient, there, input("L0", 1));
  await new Promise((resolve) => setTimeout(resolve, 0));
  lateBy = 0;
  markEditsWritten(here, [{ id: edit.id, rev: editRev(edit) }])._unsafeUnwrap();
  await until(() => expect(gaps(shown())).toEqual({}));
  expect(editsOnTheirWay(there)).toBe(true);
  await editsSettled(there);
});

const loc = fc.constantFrom(...ELEMENTS);
const step = fc.oneof(
  // The user drags a slider here (0: back where it started).
  { weight: 4, arbitrary: fc.record({ do: fc.constant("drag" as const), loc, gap: fc.nat(3) }) },
  // Reset, here.
  { weight: 1, arbitrary: fc.record({ do: fc.constant("undo" as const) }) },
  // An outside agent writes an edit into the code, or it's Reset elsewhere.
  { weight: 2, arbitrary: fc.record({ do: fc.constant("written" as const), loc }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("reset" as const) }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("down" as const) }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("up" as const) }) },
  { weight: 4, arbitrary: fc.record({ do: fc.constant("wait" as const), ms: fc.integer({ min: 0, max: 300 }) }) },
);

// Whatever the user drags here while main's news comes in: a value being
// dragged never jumps back to an older one while it's on its way to main,
// nor does one that was Reset come back, and once it all settles the window shows main's edits.
test("a drag never jumps back, and the window always ends up with main's edits", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const pass = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    await new Promise((resolve) => setImmediate(resolve));
  };
  await fc.assert(
    fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 20 }), fc.integer({ min: 0, max: 100 }), async (steps, ms) => {
      const ws = crypto.randomUUID();
      const inMain = () => listEdits(ws)._unsafeUnwrap();
      lateBy = ms;
      connection.up();
      const { queryClient, shown } = openWindow(queryKeys.edits.byWorkspace(ws), inMain);
      let settled = true;
      let drags = 0;
      const dragged: Record<string, number> = {};
      // Reset here, and not dragged since.
      const undone = new Set<string>();
      const steady = (when: string) => {
        if (settled) return;
        for (const [key, gap] of Object.entries(dragged)) expect(gaps(shown())?.[key] ?? 0, `${key} ${when}`).toBe(gap);
      };
      try {
        for (const s of steps) {
          if (s.do === "drag" || s.do === "undo") {
            if (settled) for (const key of ELEMENTS) delete dragged[key];
            settled = false;
            const mine = ++drags;
            if (s.do === "drag") {
              saveEdit(queryClient, ws, input(s.loc, s.gap));
              dragged[s.loc] = s.gap;
              undone.delete(s.loc);
            } else {
              resetEdits(queryClient, ws);
              for (const key of ELEMENTS) {
                dragged[key] = 0;
                undone.add(key);
              }
            }
            void editsSettled(ws).then(() => {
              if (mine === drags) settled = true;
            });
          } else if (s.do === "written") {
            const edit = inMain().edits.find((e) => e.element.ref.loc === s.loc);
            if (edit) markEditsWritten(ws, [{ id: edit.id, rev: editRev(edit) }])._unsafeUnwrap();
          } else if (s.do === "reset") removeEdits(ws)._unsafeUnwrap();
          else if (s.do === "wait") {
            for (let left = s.ms; left > 0; left -= 20) {
              await pass(Math.min(left, 20));
              steady("mid-drag");
            }
          } else connection[s.do]();
          steady(`after ${s.do}`);
        }
        connection.up();
        for (let i = 0; i < 10; i++) await pass(4000);
        expect(settled).toBe(true);
        expect(gaps(shown())).toEqual(gaps(inMain()));
        for (const key of undone) expect(gaps(inMain()), `${key} stays undone`).not.toHaveProperty(key);
      } finally {
        closeAll();
        await pass(0);
      }
      expect(appEvents.listenerCount("event")).toBe(0);
    }),
    { numRuns: 200 },
  );
});
