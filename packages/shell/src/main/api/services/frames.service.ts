import { ok } from "neverthrow";
import {
  createComponents,
  deleteComponents,
  discardComponents,
  listComponents,
  type NewComponent,
} from "./component.service";
import { getFrameLayouts, saveFrameLayouts, type FramePlace } from "./frame-layout.service";

// A workspace's frames: each its file (component.service) and where it is on
// the canvas (frame-layout.service), read and changed together here.

// `layout` is null until the canvas has put the frame somewhere: one the
// agent wrote is lined up after the rest, and saved there.
export type Frame = { name: string; layout: FramePlace | null };
export type NewFrame = NewComponent & { layout: Omit<FramePlace, "componentName"> };

// A workspace's reads, new frames and moves, one after the other as they
// came: no read finds a new frame's file without its place, and a move sent
// before a frame was made can't land on it after.
const turns = new Map<string, Promise<unknown>>();
const inTurn = <T>(workspaceId: string, work: () => Promise<T>): Promise<T> => {
  const mine = (turns.get(workspaceId) ?? Promise.resolve()).then(work);
  const over = mine
    .catch(() => {})
    .then(() => {
      if (turns.get(workspaceId) === over) turns.delete(workspaceId);
    });
  turns.set(workspaceId, over);
  return mine;
};

export const listFrames = (workspaceId: string) =>
  inTurn(workspaceId, async () => {
    const [components, layouts] = await Promise.all([listComponents(workspaceId), getFrameLayouts(workspaceId)]);
    if (components.isErr()) return components;
    if (layouts.isErr()) return layouts;
    const byName = new Map(layouts.value.map((l) => [l.componentName, l]));
    return ok(components.value.map(({ name }): Frame => ({ name, layout: byName.get(name) ?? null })));
  });

// New frames from the canvas (a paste, a duplicate, an undone delete), each
// where it's given: all of them or none. The files first: a name that's taken
// is refused there, and the frame that has it keeps its place.
export const createFrames = (workspaceId: string, frames: NewFrame[]) =>
  inTurn(workspaceId, async () => {
    const created = await createComponents(workspaceId, frames.map(({ name, source }) => ({ name, source })));
    if (created.isErr()) return created;
    const saved = await saveFrameLayouts(
      workspaceId,
      frames.map(({ name, layout }) => ({ ...layout, componentName: name })),
    );
    if (saved.isErr()) {
      await discardComponents(workspaceId, created.value);
      return saved;
    }
    return created;
  });

// To the trash (deleteComponents). Their places are kept: written again (as an
// agent does to a file), or put back, a frame is where it was. Not in turn: it
// changes no place, and the OS trash can take longer than a closing window
// waits for its moves to be saved.
export const deleteFrames = deleteComponents;

// Puts these frames where they're given, and leaves the others where they are.
export const placeFrames = (workspaceId: string, places: FramePlace[]) =>
  inTurn(workspaceId, () => saveFrameLayouts(workspaceId, places));
