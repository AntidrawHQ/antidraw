import { useEffect, useRef } from "react";
import { useStore, useStoreApi } from "@xyflow/react";
import { useCanvasControls, type FrameNode } from "@/renderer/canvas/Canvas";
import { useCommand } from "@/renderer/keys/react";
import { hasSelectedText } from "@/renderer/keys/context";
import { CLIP_TYPE, setEditing, useFrameEdits } from "./use-frame-edits";

// The canvas's editing: its shortcuts and the clipboard. Rendered inside the
// Canvas of the page that's open.
//
// Its keys are commands in the app's keymap (keys/keymap): bound there, with
// when each applies (a workspace up, not typing, not in a dialog), and
// handled here, on this canvas's frames, while it's mounted. A command that
// has nothing to act on returns false, and the key is the page's (Mod+A with
// no frames to select still selects the page's text).
//
// Copy, cut and paste come as the page's clipboard events, not as keys: the
// window's Edit menu has the keys, and either way the page gets the event.
// Inside a frame (one that's interactive) the keys are the frame's page's, so
// its text copies as text.

export const CanvasEditing = ({ workspaceId, page }: { workspaceId: string; page: string }) => {
  const edits = useFrameEdits(workspaceId, page);
  const controls = useCanvasControls();
  const store = useStoreApi<FrameNode>();
  const domNode = useStore((s) => s.domNode);

  // Each move the user makes, to undo. One still being made (a run of arrow
  // keys) as another page is opened ends there.
  useEffect(() => {
    const stop = controls.onFramesMoved(edits.recordMoves);
    return () => {
      controls.flushMoves();
      stop();
    };
  }, [controls, edits]);

  useEffect(() => setEditing({ workspaceId, page, apply: edits.apply }), [workspaceId, page, edits]);

  // Where the pointer is on the canvas, for a paste.
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!domNode) return;
    const onPress = (e: PointerEvent) => {
      // Text selected elsewhere in the window (a chat message) stays selected
      // through a press on a frame, and a copy would be of it, not the frame.
      const selection = document.getSelection();
      if (domNode.contains(e.target as Node) && selection && hasSelectedText(selection) && !domNode.contains(selection.anchorNode)) {
        selection.removeAllRanges();
      }
    };
    const onMove = (e: PointerEvent) => {
      pointerRef.current = { x: e.clientX, y: e.clientY };
    };
    const onLeave = () => {
      pointerRef.current = null;
    };
    document.addEventListener("pointerdown", onPress, true);
    domNode.addEventListener("pointermove", onMove);
    domNode.addEventListener("pointerleave", onLeave);
    return () => {
      document.removeEventListener("pointerdown", onPress, true);
      domNode.removeEventListener("pointermove", onMove);
      domNode.removeEventListener("pointerleave", onLeave);
    };
  }, [domNode]);

  // The clipboard: the selected frames, when there are some (the keymap
  // leaves selected text to the page), and the frames copied here, when the
  // clipboard still has them.
  const copyOrCut = (e: ClipboardEvent) => {
    if (!e.clipboardData) return false;
    const clip = e.type === "cut" ? edits.cut("clipboard") : edits.copy("clipboard");
    if (!clip) return false;
    e.clipboardData.setData(CLIP_TYPE, clip.id);
    e.clipboardData.setData("text/plain", clip.text);
  };
  useCommand<ClipboardEvent>("canvas.copy", copyOrCut);
  useCommand<ClipboardEvent>("canvas.cut", copyOrCut);
  useCommand<ClipboardEvent>("canvas.paste", (e) => {
    if (!edits.holdsClip(e.clipboardData)) return false;
    edits.paste(pointerRef.current, "clipboard");
  });

  const anySelected = () => edits.selectedFrames().length > 0;
  useCommand("canvas.duplicate", () => anySelected() && (edits.duplicate("shortcut"), true));
  useCommand("canvas.delete", () => anySelected() && (edits.deleteSelected("shortcut"), true));
  useCommand("canvas.undo", () => edits.undo("shortcut"));
  useCommand("canvas.redo", () => edits.redo("shortcut"));
  useCommand("canvas.selectAll", () => store.getState().nodes.length > 0 && (edits.selectAll(), true));
  // With no tool on (the keymap's), after a frame's own Escape (leaving its
  // interactive mode: it names the key its own, data-owns-keys).
  useCommand("canvas.deselect", () => edits.clearSelection());
  // Frame to frame, from the canvas: a button's Tab is the button's, and with
  // no frames to step to, Tab is the page's (the onboarding's).
  const step = (direction: 1 | -1) => () => {
    if (document.activeElement?.closest("button, a, [role=button], [role=menuitem]")) return false;
    if (store.getState().nodes.length === 0) return false;
    edits.step(direction);
  };
  useCommand("canvas.next", step(1));
  useCommand("canvas.previous", step(-1));

  return null;
};
