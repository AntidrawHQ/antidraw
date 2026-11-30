// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useWorkspaceStore } from "@/renderer/store/workspace";

// The canvas's root as AppCanvas renders it: a press on its frames lets go
// of the chat's focus, also one React Flow cancels (Shift+click on a frame:
// Chromium then sends the pointerdown alone, with no mousedown, and moves no
// focus). A press on the right panel (its scrollbar) leaves the focus be, as
// Chromium does. What's around the root stands in, as only it is under test.

const cancel = (e: React.PointerEvent) => {
  e.preventDefault();
  e.stopPropagation();
};
vi.mock("@/renderer/canvas/Canvas", () => ({
  Canvas: () => (
    <div className="react-flow">
      <div id="frame" onPointerDownCapture={cancel} />
    </div>
  ),
  useFocusComponent: () => () => {},
}));
vi.mock("@/renderer/design/RightPanel", () => ({ RightPanel: () => <aside id="panel" />, ShowPanel: () => null }));
vi.mock("@/renderer/store/userComponents", () => ({
  useUserComponents: () => ({ data: [{ name: "Card" }], isPending: false, isError: false }),
  useUserComponentsWatcher: () => {},
}));
vi.mock("@/renderer/lib/workspace-ops", () => ({
  useDevServerStatus: () => ({ data: { running: true, port: 5173 }, isPending: false }),
  useAutoStartDevServer: () => {},
}));
vi.mock("@/renderer/lib/frame-layout-ops", () => ({
  useFrameLayouts: () => ({ data: [], isPending: false }),
  useSaveFrameLayouts: () => () => {},
}));
vi.mock("@/renderer/lib/thumbnail", () => ({ useCanvasThumbnail: () => () => {}, CoversCanvas: () => null }));
vi.mock("@/renderer/inspector/bridge", () => ({ keepSelectionIn: () => () => {} }));
vi.mock("@/renderer/lib/analytics", () => ({ track: () => {} }));

const { AppCanvas } = await import("@/renderer/Canvas");

let root: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useWorkspaceStore.setState({ activeWorkspaceId: "w" });
  document.body.innerHTML = `<textarea id="draft"></textarea><div id="root"></div>`;
  root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(<AppCanvas />));
});

afterEach(() => {
  act(() => root.unmount());
  useWorkspaceStore.setState({ activeWorkspaceId: null });
});

// The draft focused, then a press (pointerdown alone) on `id`: whether the draft kept the focus.
const draftKeepsFocusAfterPressOn = (id: string) => {
  const draft = document.getElementById("draft") as HTMLTextAreaElement;
  draft.focus();
  document.getElementById(id)!.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true }));
  return document.activeElement === draft;
};

it("lets go of the chat's focus on a press on a frame that React Flow cancels, and not on one on the right panel", () => {
  expect({ frame: draftKeepsFocusAfterPressOn("frame"), panel: draftKeepsFocusAfterPressOn("panel") }).toEqual({
    frame: false,
    panel: true,
  });
});
