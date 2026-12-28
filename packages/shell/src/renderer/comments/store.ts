import { create } from "zustand";
import type { ElementInfo } from "@/agent/protocol";
import { useWorkspaceStore } from "../store/workspace";
import { useCanvasToolStore } from "../store/canvas-tool";

// The Comment tool's state on the canvas: the box a click opened, the comment
// opened from its row or pin, and the pin a row lights. Whether it's on is the
// canvas's tool (store/canvas-tool). The comments themselves are server state
// (lib/comment-ops).

// Where a pin is: in the frame's CSS pixels, from its top left.
export type Pos = { x: number; y: number };

export type Box = { frame: string; pos: Pos; element: ElementInfo | null };

type CommentStore = {
  box: Box | null;
  opened: { id: number; edit: boolean } | null;
  lit: number | null;
  // Whether a frame is on the canvas, on any of its pages: the canvas's
  // (WorkspaceCanvas) while it's up, and with none up, none is.
  onCanvas: (frame: string) => boolean;
  setBox: (box: Box | null) => void;
  setOpened: (opened: { id: number; edit: boolean } | null) => void;
  setLit: (lit: number | null) => void;
};

const closed = { box: null, opened: null, lit: null };

export const useCommentStore = create<CommentStore>((set) => ({
  ...closed,
  onCanvas: () => false,
  setBox: (box) => set({ box }),
  setOpened: (opened) => set({ opened }),
  setLit: (lit) => set({ lit }),
}));

// Closes the box and the comment that are open on one of these frames, which
// are on other pages than the open one. Not on a frame that's gone: its open
// comment stays up (placed's CommentCard). `frameOf`: the frame a comment is on.
export const closeCommentsOn = (frames: ReadonlySet<string>, frameOf: (id: number) => string | undefined) => {
  const { box, opened, setBox, setOpened } = useCommentStore.getState();
  if (box && frames.has(box.frame)) setBox(null);
  if (opened && frames.has(frameOf(opened.id) ?? "")) setOpened(null);
};

useWorkspaceStore.subscribe((s, prev) => {
  if (s.activeWorkspaceId !== prev.activeWorkspaceId) useCommentStore.setState(closed);
});

// Leaving the Comment tool closes what it had open.
useCanvasToolStore.subscribe((s, prev) => {
  if (prev.tool === "comment" && s.tool !== "comment") useCommentStore.setState(closed);
});
