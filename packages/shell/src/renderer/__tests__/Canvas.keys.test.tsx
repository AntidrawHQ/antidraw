// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useWorkspaceStore } from "@/renderer/store/workspace";

// The canvas's root as AppCanvas renders it: a press on its frames lets go
// of the focus outside them (the chat's draft, a Design field in the right
// panel beside them), also one React Flow cancels (Shift+click on a frame:
// Chromium then sends the pointerdown alone, with no mousedown, and moves no
// focus). A field among the frames (the find card's) keeps it, and a press
// on the right panel (its scrollbar) leaves the focus be, as Chromium does.
// What's around the root stands in, as only it is under test.

const cancel = (e: React.PointerEvent) => {
  e.preventDefault();
  e.stopPropagation();
};
vi.mock("@/renderer/canvas/Canvas", () => ({
  Canvas: () => (
    <div className="react-flow">
      <div id="frame" onPointerDownCapture={cancel} />
      <input id="find" />
    </div>
  ),
  useFocusComponent: () => () => {},
}));
vi.mock("@/renderer/design/RightPanel", () => ({
  RightPanel: () => (
    <aside id="panel">
      <input id="width" />
    </aside>
  ),
  ShowPanel: () => null,
}));
vi.mock("@/renderer/lib/workspace-ops", () => ({
  useDevServerStatus: () => ({ data: { running: true, port: 5173 }, isPending: false }),
  useAutoStartDevServer: () => {},
}));
vi.mock("@/renderer/lib/frame-ops", () => ({
  useFrameNames: () => ({ data: [{ name: "Card", page: "p1" }], isPending: false, isError: false }),
  useFrameLayouts: () => ({ data: [] }),
  usePlaceFrames: () => () => {},
}));
vi.mock("@/renderer/lib/thumbnail", () => ({ useCanvasThumbnail: () => () => {}, CoversCanvas: () => null }));
// What's over the canvas, the same on every page.
vi.mock("@/renderer/components/CanvasToolbar", () => ({ CanvasToolbar: () => null }));
vi.mock("@/renderer/design/EditBar", () => ({ EditBar: () => null }));
vi.mock("@/renderer/design/use-design", () => ({ DesignSync: () => null }));
vi.mock("@/renderer/lib/page-ops", async (original) => ({ ...(await original<object>()), usePages: () => ({ data: [{ id: "p1", name: "Page 1" }], isPending: false }) }));
vi.mock("@/renderer/inspector/bridge", () => ({ keepSelectionIn: () => {}, clearSelection: () => {} }));
vi.mock("@/renderer/lib/analytics", () => ({ track: () => {} }));

const { AppCanvas } = await import("@/renderer/Canvas");

let root: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useWorkspaceStore.setState({ activeWorkspaceId: "w" });
  document.body.innerHTML = `<textarea id="draft"></textarea><div id="root"></div>`;
  root = createRoot(document.getElementById("root")!);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <AppCanvas />
      </QueryClientProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  useWorkspaceStore.setState({ activeWorkspaceId: null });
});

// `field` focused, then a press (pointerdown alone) on `on`: whether the field kept the focus.
const keepsFocus = (field: string, on: string) => {
  const el = document.getElementById(field) as HTMLInputElement;
  el.focus();
  document.getElementById(on)!.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true }));
  return document.activeElement === el;
};

it("lets go of the focus outside the frames on a press on one that React Flow cancels, and not on a press on the right panel", () => {
  expect({
    draft: keepsFocus("draft", "frame"),
    designField: keepsFocus("width", "frame"),
    findField: keepsFocus("find", "frame"),
    draftOnPanel: keepsFocus("draft", "panel"),
  }).toEqual({ draft: false, designField: false, findField: true, draftOnPanel: true });
});
