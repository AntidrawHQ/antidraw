import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { ok, err } from "neverthrow";
import { frameLayouts } from "@/main/api/models/frame-layout.model";
import { framePages, pages } from "@/main/api/models/page.model";
import { workspaces } from "@/main/api/models/workspace.model";
import { db } from "@/main/db";
import { announce } from "@/main/lib/app-events";
import { listComponents } from "./component.service";
import { getFrameLayouts, type FramePlace } from "./frame-layout.service";
import { inTurn } from "./in-turn";

// A workspace's pages, and which one each frame is on. The window, the chat
// and agents outside the app all change them with the commands here, and the
// window hears of it as news (shared/app-events).

export type Page = { id: string; name: string };

const failed = (message: string) => err({ status: 500 as const, code: "DB_ERROR", message });
const notFound = err({ status: 404 as const, code: "PAGE_NOT_FOUND", message: "That page isn't there any more" });

const inWorkspace = (workspaceId: string) =>
  db
    .select({ id: pages.id, name: pages.name, position: pages.position, createdAt: pages.createdAt })
    .from(pages)
    .where(eq(pages.workspaceId, workspaceId))
    .orderBy(asc(pages.position));

// The pages in order, and the one a frame is on. A workspace that has none
// yet, new or from before there were pages, gets its first here, so nothing
// that makes a workspace has to. For within a turn.
export const readPages = async (workspaceId: string) => {
  try {
    let found = await inWorkspace(workspaceId);
    if (found.length === 0) {
      const [workspace] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId));
      if (!workspace) return err({ status: 404 as const, code: "NOT_FOUND", message: "Workspace not found" });
      await db.insert(pages).values({ workspaceId, name: "Page 1", position: 0, createdAt: new Date() });
      found = await inWorkspace(workspaceId);
    }
    const rows = await db
      .select({ name: framePages.componentName, page: framePages.pageId })
      .from(framePages)
      .where(eq(framePages.workspaceId, workspaceId));
    const byName = new Map(rows.map((r) => [r.name, r.page]));
    const oldest = found.reduce((a, b) => (b.createdAt < a.createdAt ? b : a)).id;
    return ok({
      list: found.map(({ id, name }): Page => ({ id, name })),
      pageOf: (name: string) => byName.get(name) ?? oldest,
      // Whether it was put on one, by name: not on the oldest for want of it.
      wasPut: (name: string) => byName.has(name),
      // For the next page: after them all, in the list and in age, though the
      // clock hasn't moved on or was set back.
      next: {
        position: Math.max(...found.map((p) => p.position)) + 1,
        createdAt: new Date(Math.max(Date.now(), ...found.map((p) => p.createdAt.getTime() + 1))),
      },
    });
  } catch (_e) {
    return failed("Failed to get pages");
  }
};

const onPage = (workspaceId: string, page: string, names: string[]) =>
  db
    .insert(framePages)
    .values(names.map((componentName) => ({ workspaceId, componentName, pageId: page })))
    .onConflictDoUpdate({
      target: [framePages.workspaceId, framePages.componentName],
      set: { pageId: sql`excluded.page_id` },
    });

// Puts these frames on a page readPages has. For within a turn.
export const putOnPage = async (workspaceId: string, page: string, names: string[]) => {
  try {
    if (names.length > 0) await onPage(workspaceId, page, names);
    return ok(true);
  } catch (_e) {
    return failed("Failed to put frames on the page");
  }
};

export const listPages = (workspaceId: string) =>
  inTurn(workspaceId, async () => (await readPages(workspaceId)).map(({ list }) => list));

// Last in the list. Without a name it's the next "Page 2".
export const createPage = (workspaceId: string, name?: string) =>
  inTurn(workspaceId, async () => {
    const read = await readPages(workspaceId);
    if (read.isErr()) return err(read.error);
    const { list, next } = read.value;
    const taken = new Set(list.map((p) => p.name));
    let n = list.length + 1;
    while (taken.has(`Page ${n}`)) n++;
    try {
      const [page] = await db
        .insert(pages)
        .values({ workspaceId, name: name ?? `Page ${n}`, ...next })
        .returning({ id: pages.id, name: pages.name });
      announce({ type: "pages.changed", workspaceId });
      return ok(page!);
    } catch (_e) {
      return failed("Failed to create the page");
    }
  });

export const renamePage = (workspaceId: string, page: string, name: string) =>
  inTurn(workspaceId, async () => {
    try {
      const renamed = await db
        .update(pages)
        .set({ name })
        .where(and(eq(pages.workspaceId, workspaceId), eq(pages.id, page)))
        .returning({ id: pages.id });
      if (renamed.length === 0) return notFound;
      announce({ type: "pages.changed", workspaceId });
      return ok(true);
    } catch (_e) {
      return failed("Failed to rename the page");
    }
  });

// Moves one page in the list to just before another, or to the end (null).
// Not the whole order: that would be refused, or undo it, when a page came or
// went meanwhile.
export const movePage = (workspaceId: string, page: string, before: string | null) =>
  inTurn(workspaceId, async () => {
    const read = await readPages(workspaceId);
    if (read.isErr()) return err(read.error);
    const ids = read.value.list.map((p) => p.id);
    if (!ids.includes(page) || (before !== null && !ids.includes(before))) return notFound;
    if (before === page) return ok(true);
    const order = ids.filter((id) => id !== page);
    order.splice(before === null ? order.length : order.indexOf(before), 0, page);
    try {
      const [first, ...rest] = order.map((id, position) => db.update(pages).set({ position }).where(eq(pages.id, id)));
      await db.batch([first!, ...rest]);
      announce({ type: "pages.changed", workspaceId });
      return ok(true);
    } catch (_e) {
      return failed("Failed to move the page");
    }
  });

// Only an empty page, and never the last one: its frames are moved or deleted
// first. Where its deleted frames were goes with it: one written again is
// lined up on the page it lands on, not dropped on what's there.
export const deletePage = (workspaceId: string, page: string) =>
  inTurn(workspaceId, async () => {
    const read = await readPages(workspaceId);
    if (read.isErr()) return err(read.error);
    const { list, pageOf } = read.value;
    if (!list.some((p) => p.id === page)) return notFound;
    const frames = await listComponents(workspaceId);
    if (frames.isErr()) return err(frames.error);
    if (frames.value.some((f) => pageOf(f.name) === page)) {
      return err({ status: 409 as const, code: "PAGE_NOT_EMPTY", message: "Move or delete the page's frames first" });
    }
    if (list.length === 1) {
      return err({ status: 409 as const, code: "LAST_PAGE", message: "A workspace needs at least one page" });
    }
    const layouts = await getFrameLayouts(workspaceId);
    if (layouts.isErr()) return err(layouts.error);
    const gone = layouts.value.map((l) => l.componentName).filter((name) => pageOf(name) === page);
    try {
      await db.batch([
        db
          .delete(frameLayouts)
          .where(and(eq(frameLayouts.workspaceId, workspaceId), inArray(frameLayouts.componentName, gone))),
        db.delete(framePages).where(eq(framePages.pageId, page)),
        db.delete(pages).where(eq(pages.id, page)),
      ]);
      announce({ type: "pages.changed", workspaceId });
      return ok(true);
    } catch (_e) {
      return failed("Failed to delete the page");
    }
  });

const GAP = 100;
const overlap = (a: FramePlace, b: FramePlace) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// Where frames go on a page that has others: where they are now, or, when one
// would cover a frame there, all of them to the right of the rest.
const clearOf = (moving: FramePlace[], there: FramePlace[]) => {
  if (!moving.some((m) => there.some((t) => overlap(m, t)))) return moving;
  const by = Math.max(...there.map((t) => t.x + t.width)) + GAP - Math.min(...moving.map((m) => m.x));
  return moving.map((m) => ({ ...m, x: m.x + by }));
};

// Moves frames to a page: all of them or none. An agent may name ones it has
// yet to write (`ahead`), which are there from the start once it does; without
// it a name that isn't on the canvas is refused. Answers which weren't.
export const moveFramesToPage = (workspaceId: string, page: string, names: string[], { ahead = false } = {}) =>
  inTurn(workspaceId, async () => {
    const read = await readPages(workspaceId);
    if (read.isErr()) return err(read.error);
    const { list, pageOf, wasPut } = read.value;
    if (!list.some((p) => p.id === page)) return notFound;
    const frames = await listComponents(workspaceId);
    if (frames.isErr()) return err(frames.error);
    const all = new Set(frames.value.map((f) => f.name));
    const missing = names.filter((name) => !all.has(name));
    if (missing.length > 0 && !ahead) {
      return err({ status: 404 as const, code: "FRAME_NOT_FOUND", message: `${missing[0]} isn't on the canvas` });
    }
    // One on the oldest page only for want of another is put there by name
    // too, or, new, it would still go to the page that's open (listFrames).
    const putting = [...new Set(names)].filter((name) => pageOf(name) !== page || !wasPut(name));
    if (putting.length === 0) return ok({ missing });
    const moving = new Set(putting.filter((name) => pageOf(name) !== page));

    const layouts = await getFrameLayouts(workspaceId);
    if (layouts.isErr()) return err(layouts.error);
    const placed = layouts.value.filter((l) => all.has(l.componentName));
    const places = clearOf(
      placed.filter((l) => moving.has(l.componentName)),
      placed.filter((l) => pageOf(l.componentName) === page),
    );
    try {
      await db.batch([
        onPage(workspaceId, page, putting),
        ...places.map(({ componentName, x }) =>
          db
            .update(frameLayouts)
            .set({ x })
            .where(and(eq(frameLayouts.workspaceId, workspaceId), eq(frameLayouts.componentName, componentName))),
        ),
      ]);
      if ([...moving].some((name) => all.has(name))) announce({ type: "frames.changed", workspaceId });
      return ok({ missing });
    } catch (_e) {
      return failed("Failed to move frames to the page");
    }
  });
