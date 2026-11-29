import { useEffect } from "react";
import { useCommand } from "@/renderer/keys/react";
import { pickCanvasTool, useCommentStore } from "./store";

// The Comment tool's commands, mounted inside the canvas (and the preview
// window), as InspectorControls'. The keys, and when they apply, are the
// keymap's (keys/keymap):
//   C     start commenting (it stays on: Esc or V stops it)
//   V     back to the pointer
//   Esc   close the open comment, then stop commenting
// The box's own field takes its keys first (↵, ⌘↵, Esc): typing.

export const CommentControls = () => {
  useCommand("tool.comment", () => pickCanvasTool("comment", "shortcut"));
  useCommand("tool.pointer", () => pickCanvasTool("pointer", "shortcut"));
  useCommand("comment.escape", () => {
    const s = useCommentStore.getState();
    if (s.box || s.opened) {
      s.setBox(null);
      s.setOpened(null);
    } else s.setActive(false);
  });

  // Leaving the canvas ends commenting.
  useEffect(() => () => useCommentStore.getState().setActive(false), []);

  return null;
};
