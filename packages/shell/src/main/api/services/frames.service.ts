import { err, ok } from "neverthrow";
import { getMirror } from "@/main/mcp/canvas-mirror";
import { openPageOf } from "@/shared/utils/pages";
import {
  createComponents,
  deleteComponents,
  discardComponents,
  listComponents,
  type NewComponent,
} from "./component.service";
import { getFrameLayouts, saveFrameLayouts, type FramePlace } from "./frame-layout.service";
import { inTurn } from "./in-turn";
import { putOnPage, readPages, type Page } from "./pages.service";

// A workspace's frames: each its file (component.service), its page
// (pages.service) and where it is on that page's canvas (frame-layout.service),
// read and changed together here.

// `layout` is null until the canvas has put the frame somewhere: one an
// agent wrote is lined up after the rest, and saved there.
export type Frame = { name: string; page: string; layout: FramePlace | null };
export type NewFrame = NewComponent & { layout: Omit<FramePlace, "componentName"> };

// The page the window has open there, or would on going to it.
const openPageIn = (workspaceId: string, pages: Page[]) => openPageOf(pages, getMirror().pickedPages?.[workspaceId]).id;

// A new frame goes on the page that's open as it appears, whoever wrote its
// file and however. That's decided here, as it's first read: whatever says a
// file came, this is how anyone hears of it, so none has it on another page
// first. New is never put on a page, nor placed on a canvas: a file written
// again keeps its page. For within a turn.
const readFrames = async (workspaceId: string) => {
  const [components, layouts, pages] = await Promise.all([
    listComponents(workspaceId),
    getFrameLayouts(workspaceId),
    readPages(workspaceId),
  ]);
  if (components.isErr()) return err(components.error);
  if (layouts.isErr()) return err(layouts.error);
  if (pages.isErr()) return err(pages.error);
  const byName = new Map(layouts.value.map((l) => [l.componentName, l]));
  const { list, pageOf, wasPut } = pages.value;
  const fresh = new Set(components.value.map((c) => c.name).filter((name) => !wasPut(name) && !byName.has(name)));
  const freshPage = openPageIn(workspaceId, list);
  const put = await putOnPage(workspaceId, freshPage, [...fresh]);
  if (put.isErr()) return err(put.error);
  const frames = components.value.map(
    ({ name }): Frame => ({
      name,
      page: fresh.has(name) ? freshPage : pageOf(name),
      layout: byName.get(name) ?? null,
    }),
  );
  return ok({ pages: list, frames });
};

export const listFrames = (workspaceId: string) =>
  inTurn(workspaceId, async () => (await readFrames(workspaceId)).map(({ frames }) => frames));

// The pages in order, each with its frames. Read in one turn, so every frame is
// on a page that's in the list.
export const listFramesByPage = (workspaceId: string) =>
  inTurn(workspaceId, async () =>
    (await readFrames(workspaceId)).map(({ pages, frames }) =>
      pages.map((page) => ({ ...page, frames: frames.filter((f) => f.page === page.id) })),
    ),
  );

// The pages as agents are told of them.
export const describePages = async (workspaceId: string) =>
  (await listFramesByPage(workspaceId)).map((pages) => {
    const open = openPageIn(workspaceId, pages);
    return pages.map(({ id, name, frames }) => ({
      id,
      name,
      open: id === open,
      components: frames.map((f) => f.name),
    }));
  });

// New frames from the canvas (a paste, a duplicate, an undone delete), each
// where it's given: all of them or none. On `page`, or without it on the one a
// frame of its name was last on. The files first: a name that's taken is
// refused there, and the frame that has it keeps its place.
export const createFrames = (workspaceId: string, frames: NewFrame[], page?: string) =>
  inTurn(workspaceId, async () => {
    const pages = await readPages(workspaceId);
    if (pages.isErr()) return err(pages.error);
    const { list, pageOf } = pages.value;
    if (page !== undefined && !list.some((p) => p.id === page)) {
      return err({ status: 404 as const, code: "PAGE_NOT_FOUND", message: "That page isn't there any more" });
    }
    const created = await createComponents(workspaceId, frames.map(({ name, source }) => ({ name, source })));
    if (created.isErr()) return err(created.error);
    const made = frames.map(
      ({ name, layout }): Frame => ({ name, page: page ?? pageOf(name), layout: { ...layout, componentName: name } }),
    );
    const placed = await saveFrameLayouts(workspaceId, made.flatMap((f) => f.layout ?? []));
    const saved = placed.isOk() && page !== undefined ? await putOnPage(workspaceId, page, created.value) : placed;
    if (saved.isErr()) {
      await discardComponents(workspaceId, created.value);
      return err(saved.error);
    }
    return ok(made);
  });

// To the trash (deleteComponents). Their pages and places are kept: written
// again (as an agent does to a file), or put back, a frame is where it was.
export const deleteFrames = (...args: Parameters<typeof deleteComponents>) =>
  inTurn(args[0], () => deleteComponents(...args));

// Puts these frames where they're given, and leaves the others where they are.
// `page` is the one a frame was on as it was put there: a frame that has gone
// to another page since (an agent's doing) stays where it is on that one.
export const placeFrames = (workspaceId: string, places: (FramePlace & { page?: string })[]) =>
  inTurn(workspaceId, async () => {
    const pages = await readPages(workspaceId);
    if (pages.isErr()) return err(pages.error);
    const { pageOf } = pages.value;
    return saveFrameLayouts(
      workspaceId,
      places.flatMap(({ page, ...place }) =>
        page === undefined || page === pageOf(place.componentName) ? [place] : [],
      ),
    );
  });
