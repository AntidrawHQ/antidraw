import { useMemo } from "react";
import { useReactFlow, useStoreApi } from "@xyflow/react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  frameLayoutOf,
  frameNodeId,
  useCanvasControls,
  type FrameLayout,
  type FrameMove,
  type FrameNode,
} from "@/renderer/canvas/Canvas";
import { getComponentSource } from "@/renderer/lib/api";
import { createFrames, deleteFrames, framesQuery } from "@/renderer/lib/frame-ops";
import { pagesQuery } from "@/renderer/lib/page-ops";
import { usePagesStore } from "@/renderer/store/pages";
import { track } from "@/renderer/lib/analytics";
import { centredOn, copyName, offsetBy, PASTE_OFFSET } from "./frames";
import { UndoStack, type Apply } from "./undo-stack";

// The canvas's own changes to its frames: copy, cut, paste, duplicate and
// delete, each undoable, and the selection. A frame is a file, so a paste
// writes one and a delete moves one to the trash.
//
// The canvas shows the app's list of frames (lib/frame-ops). A change here is
// main's to make, and then the list's, and the canvas draws it from there, as
// it does a frame the agent made.

// A frame as copied: its source then, and where it was.
export type ClipFrame = { name: string; source: string; layout: FrameLayout };

// What the user did, and on which page, to undo: what it was, not how to undo
// it (`apply`, of that page's canvas, which is opened for it).
type Entry = { page: string } & (
  | { type: "moved"; moves: FrameMove[] }
  // Frames made (a paste, a duplicate): undone, they go, unless one has
  // changed since (the agent's edit is kept); redone, they're back where
  // they were when undone.
  | { type: "created"; frames: ClipFrame[] }
  // Frames deleted: undone, they're back where they were.
  | { type: "deleted"; frames: ClipFrame[] }
);

// What the clipboard holds, when it's frames. The system clipboard gets its
// id (and its names, as text): a paste is of these frames only if the
// clipboard still has them, and not text copied since.
type Clip = {
  id: string;
  workspaceId: string;
  text: string;
  frames: Promise<ClipFrame[]>;
  // How many times it's been pasted on each page: each lands further on.
  pastes: Map<string, number>;
  // Where it was last pasted under the pointer, and how many times running:
  // a paste under a pointer that hasn't moved lands further on too.
  under?: { x: number; y: number; times: number };
};

export const CLIP_TYPE = "application/x-antidraw-frames";

// One for the app: the clipboard outlives a switch of workspace.
let clip: Clip | null = null;

export type Via = "shortcut" | "clipboard";

// The editing of the canvas that's open (CanvasEditing, while it's mounted),
// for an undo of what was done on another page: it's undone there.
type Editing = { workspaceId: string; page: string; apply: Apply<Entry> };
let editing: Editing | null = null;
const waiting = new Set<() => void>();
export const setEditing = (now: Editing) => {
  editing = now;
  waiting.forEach((check) => check());
  return () => {
    if (editing === now) editing = null;
  };
};

// How long an undo waits for its page to open. With no canvas up (the dev
// server restarting), none does.
const OPENS_MS = 1000;

const openEditing = (workspaceId: string, page: string) =>
  new Promise<Editing | null>((resolve) => {
    const there = () => editing?.workspaceId === workspaceId && editing.page === page;
    if (there()) return resolve(editing);
    const check = () => there() && done();
    const done = () => {
      clearTimeout(timer);
      waiting.delete(check);
      resolve(there() ? editing : null);
    };
    const timer = setTimeout(done, OPENS_MS);
    waiting.add(check);
    usePagesStore.getState().openPage(workspaceId, page);
  });

const failed = (prefix: string) => (error: unknown) => {
  throw new Error(`${prefix}${error instanceof Error ? error.message : String(error)}`);
};

// Whether it takes its frames away: frames made, undone, go; frames deleted,
// undone, are back. Redone, the other way.
const goes = (entry: Entry, direction: "undo" | "redo") => (entry.type === "created") === (direction === "undo");

const report = (error: unknown) => {
  console.error("[canvas-edit]", error);
  toast(error instanceof Error ? error.message : "Couldn't change the canvas");
};

// A workspace's undo stack, kept across switches to the others.
const stacks = new Map<string, UndoStack<Entry>>();
const undoStackFor = (workspaceId: string) => {
  let stack = stacks.get(workspaceId);
  if (!stack) {
    stack = new UndoStack<Entry>(report);
    stacks.set(workspaceId, stack);
  }
  return stack;
};

// How long a change waits for the canvas to show it before going on. It
// shows within a frame or two; a canvas that's down never does.
const SHOWN_MS = 1000;

// Its frames in reading order: rows, top to bottom, then left to right.
const ROW = 200;
const readingOrder = (a: FrameNode, b: FrameNode) =>
  Math.floor(a.position.y / ROW) - Math.floor(b.position.y / ROW) || a.position.x - b.position.x;

// The edits of one page's canvas: what they make goes on that page.
export const useFrameEdits = (workspaceId: string, page: string) => {
  const reactFlow = useReactFlow<FrameNode>();
  const store = useStoreApi<FrameNode>();
  const controls = useCanvasControls();
  const queryClient = useQueryClient();

  return useMemo(() => {
    const stack = undoStackFor(workspaceId);
    const nodes = () => reactFlow.getNodes();
    const selected = () => nodes().filter((n) => n.selected);

    // Once the canvas shows a change (frames on it, off it, or selected):
    // the next, an undo's or a second duplicate's, finds the canvas as this
    // one left it.
    const until = (there: () => boolean) =>
      new Promise<void>((resolve) => {
        if (there()) return resolve();
        const done = () => {
          clearTimeout(timer);
          stop();
          resolve();
        };
        const stop = store.subscribe(() => there() && done());
        const timer = setTimeout(done, SHOWN_MS);
      });
    const shown = (names: string[], present: boolean) => {
      const ids = names.map(frameNodeId);
      return until(() => ids.every((id) => store.getState().nodeLookup.has(id) === present));
    };

    // These frames selected, and no others. Not addSelectedNodes: with Cmd
    // still down (as it is after Cmd+D or Cmd+Z) that adds to the selection.
    const select = async (names: string[]) => {
      const { nodeLookup, triggerNodeChanges } = store.getState();
      const ids = new Set(names.map(frameNodeId).filter((id) => nodeLookup.has(id)));
      if (ids.size === 0) return;
      triggerNodeChanges(
        [...nodeLookup.values()].flatMap((n) =>
          !!n.selected === ids.has(n.id) ? [] : [{ id: n.id, type: "select" as const, selected: ids.has(n.id) }],
        ),
      );
      await until(() => [...store.getState().nodeLookup.values()].every((n) => !!n.selected === ids.has(n.id)));
    };

    // Frames a delete or a cut is taking, still on the canvas until it has:
    // a second press meanwhile isn't of them.
    const leaving = new Set<string>();
    const staying = () => selected().filter((n) => !leaving.has(n.data.componentName));
    // From the press, until they've gone (or couldn't).
    const leave = (names: string[]) => {
      for (const name of names) leaving.add(name);
      return () => names.forEach((name) => leaving.delete(name));
    };

    const layoutsOf = (names: string[]) => {
      const byName = new Map(nodes().map((n) => [n.data.componentName, frameLayoutOf(n)]));
      return new Map(names.flatMap((name) => (byName.has(name) ? [[name, byName.get(name)!] as const] : [])));
    };

    // The workspace's frames, on every page.
    const listed = () => queryClient.getQueryData(framesQuery(workspaceId).queryKey) ?? [];
    // Names, lower case: the canvas's, and these files' (one the canvas
    // hasn't drawn yet).
    const namesWith = (files: { name: string }[]) =>
      new Set([...nodes().map((n) => n.data.componentName), ...files.map((f) => f.name)].map((n) => n.toLowerCase()));
    // Every name a new frame can't have: a frame has it, whatever its page.
    const takenNames = () => namesWith(listed());

    const sourcesOf = async (frames: FrameNode[]) =>
      Promise.all(
        frames.map(async (n): Promise<ClipFrame> => {
          const result = await getComponentSource(workspaceId, n.data.componentName);
          if (result.isErr()) throw new Error(`Couldn't read ${n.data.componentName}`);
          return { name: n.data.componentName, source: result.value.source, layout: frameLayoutOf(n) };
        }),
      );

    // Writes the frames' files, each with its place, and selects them once
    // they're on the canvas.
    const create = async (frames: ClipFrame[], on = page) => {
      const names = frames.map((f) => f.name);
      const result = await createFrames(queryClient, workspaceId, on, frames);
      if (result.isErr()) throw new Error(result.error.message);
      await shown(names, true);
      await select(names);
    };

    // Trashes the frames' files and gives back what they were, and where.
    // With `known` (the frames as the canvas last wrote or read them), one
    // that has changed since is refused. Throws if none went.
    const remove = async (names: string[], known?: ClipFrame[]) => {
      const layouts = layoutsOf(names);
      const was = new Map((known ?? []).map((f) => [f.name, f.layout]));
      const result = await deleteFrames(
        queryClient,
        workspaceId,
        names,
        known?.map(({ name, source }) => ({ name, source })),
      );
      if (result.isErr()) throw new Error(result.error.message);
      // `missing`: gone already (the agent's doing), so off the canvas too.
      const { deleted, failed: refused, missing = [] } = result.value;
      const gone = [...deleted.map((d) => d.name), ...missing];
      if (gone.length === 0) throw new Error(`Couldn't move ${refused.join(", ")} to the trash`);
      if (refused.length > 0) toast(`Couldn't move ${refused.join(", ")} to the trash`);
      await shown(gone, false);
      return deleted.map(
        (d): ClipFrame => ({
          ...d,
          layout: layouts.get(d.name) ?? was.get(d.name) ?? { componentName: d.name, x: 0, y: 0, width: 400, height: 300 },
        }),
      );
    };

    // The page to undo or redo an entry on: where its frames are now, for one
    // that takes them away, and otherwise the page it was made on. None, with
    // those gone: any will do.
    const pageFor = (entry: Entry, direction: "undo" | "redo") => {
      const pages = queryClient.getQueryData(pagesQuery(workspaceId).queryKey) ?? [];
      const names = new Set(entry.type === "moved" ? entry.moves.map((m) => m.componentName) : entry.frames.map((f) => f.name));
      const on = listed().filter((f) => names.has(f.name)).map((f) => f.page);
      if (entry.type === "moved" || goes(entry, direction)) return on.includes(entry.page) ? entry.page : on[0];
      return pages.some((p) => p.id === entry.page) ? entry.page : undefined;
    };
    const applyThere: Apply<Entry> = async (entry, direction) => {
      const there = pageFor(entry, direction) ?? editing?.page ?? page;
      // Its frames have all gone to another page: where they were on this one
      // isn't a place on that.
      if (entry.type === "moved" && there !== entry.page) return entry;
      return ((await openEditing(workspaceId, there))?.apply ?? apply)(entry, direction);
    };

    // An entry undone or redone, on this canvas, and the entry as it is after.
    const apply = async (entry: Entry, direction: "undo" | "redo"): Promise<Entry> => {
      if (entry.type === "moved") {
        const side = direction === "undo" ? "from" : "to";
        controls.moveFrames(entry.moves.map((m) => ({ componentName: m.componentName, ...m[side] })));
        await select(entry.moves.map((m) => m.componentName));
        return entry;
      }
      const prefix = direction === "undo" ? "Can't undo: " : "Can't redo: ";
      const on = pageFor(entry, direction) ?? page;
      if (!goes(entry, direction)) {
        await create(entry.frames, on).catch(failed(prefix));
        return entry;
      }
      // The ones that went, where they were as they went: one the trash
      // refused is still a file, and no longer this entry's.
      const gone = await remove(entry.frames.map((f) => f.name), entry.frames).catch(failed(prefix));
      if (gone.length === 0) throw new Error(`${prefix}its frames are gone already`);
      return { ...entry, page: on, frames: gone };
    };

    const edited = (action: string, count: number, via: Via) =>
      track("canvas_frames_edited", { action, count, via });

    // The view's middle, and whether a box is in the view, on the canvas.
    const view = () => {
      const rect = store.getState().domNode?.getBoundingClientRect();
      if (!rect) return null;
      const topLeft = reactFlow.screenToFlowPosition({ x: rect.left, y: rect.top });
      const bottomRight = reactFlow.screenToFlowPosition({ x: rect.right, y: rect.bottom });
      return {
        middle: { x: (topLeft.x + bottomRight.x) / 2, y: (topLeft.y + bottomRight.y) / 2 },
        shows: (l: FrameLayout) =>
          l.x < bottomRight.x && l.x + l.width > topLeft.x && l.y < bottomRight.y && l.y + l.height > topLeft.y,
      };
    };

    return {
      // The selected frames, onto the clipboard: their sources as they are
      // now. Null: none selected, so the clipboard's the page's.
      copy(via: Via) {
        const frames = staying();
        if (frames.length === 0) return null;
        const names = frames.map((n) => n.data.componentName);
        const copied = sourcesOf(frames);
        copied.catch(() => {}); // Reported if it's pasted.
        clip = { id: crypto.randomUUID(), workspaceId, text: names.join("\n"), frames: copied, pastes: new Map() };
        edited("copy", frames.length, via);
        return clip;
      },

      // Copied, then deleted: undone, they're back.
      cut(via: Via) {
        const frames = staying();
        if (frames.length === 0) return null;
        controls.flushMoves();
        const names = frames.map((n) => n.data.componentName);
        const left = leave(names);
        let settle!: { resolve: (f: ClipFrame[]) => void; reject: (e: unknown) => void };
        const cutFrames = new Promise<ClipFrame[]>((resolve, reject) => (settle = { resolve, reject }));
        cutFrames.catch(() => {});
        const cutting: Clip = { id: crypto.randomUUID(), workspaceId, text: names.join("\n"), frames: cutFrames, pastes: new Map() };
        clip = cutting;
        void stack.perform(async () => {
          try {
            const gone = await remove(names);
            settle.resolve(gone);
            if (gone.length === 0 && clip === cutting) clip = null;
            edited("cut", gone.length, via);
            return gone.length > 0 ? { type: "deleted", page, frames: gone } : null;
          } catch (e) {
            // Nothing was cut: nothing to paste.
            settle.reject(e);
            if (clip === cutting) clip = null;
            throw e;
          } finally {
            left();
          }
        });
        return cutting;
      },

      // Whether the system clipboard's frames are the ones copied here last.
      // Its text alone will do when that's all it kept (the menu's Copy).
      holdsClip(data: DataTransfer | null) {
        if (!clip || !data) return false;
        const id = data.getData(CLIP_TYPE);
        return id ? id === clip.id : data.getData("text/plain") === clip.text;
      },

      // The clipboard's frames as new ones, under the pointer (a point on
      // screen) if it's on the canvas. Else beside the ones copied, each
      // paste further on, or, with those gone (a cut) or on another page, and
      // out of view, in the middle of it. A name taken gets a copy's.
      paste(at: { x: number; y: number } | null, via: Via) {
        const pasting = clip;
        if (!pasting) return;
        if (pasting.workspaceId !== workspaceId) {
          toast("Frames paste into the workspace they were copied from");
          return;
        }
        const before = pasting.pastes.get(page) ?? 0;
        pasting.pastes.set(page, before + 1);
        const still = at && pasting.under && pasting.under.x === at.x && pasting.under.y === at.y;
        pasting.under = at ? { ...at, times: still ? pasting.under!.times + 1 : 0 } : undefined;
        const further = (pasting.under?.times ?? 0) * PASTE_OFFSET;
        controls.flushMoves();
        void stack.perform(async () => {
          const frames = await pasting.frames.catch(failed("Can't paste: "));
          const taken = takenNames();
          const here = namesWith(listed().filter((f) => f.page === page));
          const present = frames.some((f) => here.has(f.name.toLowerCase()));
          const names = frames.map((f) => (taken.has(f.name.toLowerCase()) ? copyName(f.name, taken) : (taken.add(f.name.toLowerCase()), f.name)));
          const was = frames.map((f) => f.layout);
          const shown = view();
          const under = at && reactFlow.screenToFlowPosition(at);
          const layouts = under
            ? centredOn(was, { x: under.x + further, y: under.y + further })
            : present
              ? offsetBy(was, before + 1)
              : offsetBy(!shown || was.some(shown.shows) ? was : centredOn(was, shown.middle), before);
          const made = frames.map((f, i) => ({ ...f, name: names[i]!, layout: { ...layouts[i]!, componentName: names[i]! } }));
          await create(made);
          edited("paste", made.length, via);
          return { type: "created", page, frames: made };
        });
      },

      // Copies of the selected frames, beside them. The clipboard is left be.
      duplicate(via: Via) {
        if (selected().length === 0) return;
        controls.flushMoves();
        void stack.perform(async () => {
          // The frames selected when its turn comes: after a duplicate still
          // being made, that one's copies, so each lands further on.
          const frames = selected();
          if (frames.length === 0) return null;
          const copies = await sourcesOf(frames);
          const taken = takenNames();
          const layouts = offsetBy(copies.map((c) => c.layout), 1);
          const made = copies.map((c, i) => {
            const name = copyName(c.name, taken);
            return { ...c, name, layout: { ...layouts[i]!, componentName: name } };
          });
          await create(made);
          edited("duplicate", made.length, via);
          return { type: "created", page, frames: made };
        });
      },

      deleteSelected(via: Via) {
        const names = staying().map((n) => n.data.componentName);
        if (names.length === 0) return;
        controls.flushMoves();
        const left = leave(names);
        void stack.perform(async () => {
          try {
            const gone = await remove(names);
            edited("delete", gone.length, via);
            return gone.length > 0 ? { type: "deleted", page, frames: gone } : null;
          } finally {
            left();
          }
        });
      },

      recordMoves: (moves: FrameMove[]) => void stack.push({ type: "moved", page, moves }),

      // Before each change, flushMoves: a run of arrow keys still settling is
      // a move made before it, to undo after it.
      undo(via: Via) {
        controls.flushMoves();
        void stack.undo(applyThere).then((did) => did && edited("undo", 1, via));
      },

      redo(via: Via) {
        controls.flushMoves();
        void stack.redo(applyThere).then((did) => did && edited("redo", 1, via));
      },

      selectAll: () => store.getState().addSelectedNodes(nodes().map((n) => n.id)),

      clearSelection: () => {
        if (selected().length === 0) return false;
        store.getState().unselectNodesAndEdges();
        return true;
      },

      // The next frame in reading order (or the one before), selected, and
      // brought into view if it isn't.
      step(direction: 1 | -1) {
        const ordered = [...nodes()].sort(readingOrder);
        if (ordered.length === 0) return;
        // From the last selected going on, the first going back.
        const picked = ordered.flatMap((n, i) => (n.selected ? [i] : []));
        const current = picked.length === 0 ? -1 : direction === 1 ? picked.at(-1)! : picked[0]!;
        const next = current === -1
          ? ordered[direction === 1 ? 0 : ordered.length - 1]!
          : ordered[(current + direction + ordered.length) % ordered.length]!;
        store.getState().addSelectedNodes([next.id]);
        const layout = frameLayoutOf(next);
        if (!view()?.shows(layout) || !fullyShown(layout)) {
          void reactFlow.setCenter(layout.x + layout.width / 2, layout.y + layout.height / 2, {
            zoom: reactFlow.getZoom(),
            duration: 200,
          });
        }
      },

      selectedFrames: selected,

      apply,
    };

    function fullyShown(l: FrameLayout) {
      const rect = store.getState().domNode?.getBoundingClientRect();
      if (!rect) return true;
      const topLeft = reactFlow.flowToScreenPosition({ x: l.x, y: l.y });
      const bottomRight = reactFlow.flowToScreenPosition({ x: l.x + l.width, y: l.y + l.height });
      return topLeft.x >= rect.left && topLeft.y >= rect.top && bottomRight.x <= rect.right && bottomRight.y <= rect.bottom;
    }
  }, [workspaceId, page, reactFlow, store, controls, queryClient]);
};

export type FrameEdits = ReturnType<typeof useFrameEdits>;
