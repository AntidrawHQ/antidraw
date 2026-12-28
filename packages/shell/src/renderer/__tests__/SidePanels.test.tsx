// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FileUpload, FileUploadContent } from "@/renderer/components/ui/file-upload";
import { PanelLayoutButtons } from "@/renderer/components/PanelLayoutButtons";
import { useWorkspaceStore } from "@/renderer/store/workspace";

// The chat and the pages beside the canvas: each opens and closes on its own,
// and one that's closed is as it was when it opens again.

vi.mock("@/renderer/lib/claude-code-ops", () => ({
  useWorkspaceConversations: () => ({ data: [], isLoading: false }),
  useCreateConversation: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock("@/renderer/Chat", () => ({ AppChat: () => <textarea id="draft" /> }));
vi.mock("@/renderer/PagesPanel", () => ({ PagesPanel: () => <div id="pages" /> }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { SidePanels } = await import("@/renderer/SidePanel");

const START = { sidePanels: { chat: true, pages: true }, panelLayout: "both", uiHidden: false } as const;
let root: Root;
const render = async (ui: React.ReactNode) => {
  document.body.innerHTML = `<div id="root"></div>`;
  root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(ui));
};
beforeEach(() => useWorkspaceStore.setState(START));
afterEach(() => {
  act(() => root.unmount());
  useWorkspaceStore.setState(START);
});

const store = () => useWorkspaceStore.getState();
const draft = () => document.querySelector<HTMLTextAreaElement>("#draft")!;
const usable = () =>
  ["draft", "pages"].filter((id) => {
    const el = document.getElementById(id)!;
    return !el.closest("[inert]") && !el.closest(".hidden");
  });

it("keeps the chat's draft while it's closed, hidden, or has the pages in its place", async () => {
  await render(<SidePanels />);
  const field = draft();
  field.value = "half a thought";
  const seen = [usable()];
  const after = async (change: () => void) => {
    await act(async () => change());
    seen.push(usable());
  };
  await after(() => store().toggleSidePanel("chat"));
  await after(() => store().toggleSidePanel("chat"));
  await after(() => store().setUiHidden(true));
  await after(() => store().setUiHidden(false));
  await after(() => store().setPanelLayout("one"));
  await after(() => store().showSidePanel("pages"));
  await after(() => store().toggleSidePanel("pages"));
  await after(() => store().setPanelLayout("both"));
  expect(seen).toEqual([["draft", "pages"], ["pages"], ["draft", "pages"], [], ["draft", "pages"], ["draft"], ["pages"], [], ["draft", "pages"]]);
  expect([draft() === field, field.value]).toEqual([true, "half a thought"]);
});

it("brings the rest back with a panel asked for while all are hidden, rather than closing it", async () => {
  await render(<SidePanels />);
  await act(async () => store().setUiHidden(true));
  await act(async () => store().toggleSidePanel("chat"));
  expect(usable()).toEqual(["draft", "pages"]);
});

it("picks the layout with the titlebar's buttons", async () => {
  await render(<PanelLayoutButtons />);
  const buttons = () => [...document.querySelectorAll("button")];
  const pressed = () => buttons().map((b) => b.getAttribute("aria-pressed"));
  const before = pressed();
  await act(async () => buttons()[1]!.click());
  expect([before, pressed(), store().panelLayout, store().sidePanels]).toEqual([
    ["true", "false"],
    ["false", "true"],
    "one",
    { chat: true, pages: false },
  ]);
});

it("offers the chat's drop area for files, not for a page dragged in its list", async () => {
  await render(
    <FileUpload onFilesAdded={() => {}}>
      <FileUploadContent>
        <p id="drop">Drop here</p>
      </FileUploadContent>
    </FileUpload>,
  );
  const drag = async (name: string, types: string[]) => {
    await act(async () => void window.dispatchEvent(Object.assign(new Event(name), { dataTransfer: { types, items: types, files: [] } })));
    return !!document.getElementById("drop");
  };
  expect([
    await drag("dragenter", ["application/x-antidraw-page"]),
    await drag("dragleave", ["application/x-antidraw-page"]),
    await drag("dragenter", ["Files"]),
    await drag("dragleave", ["Files"]),
  ]).toEqual([false, false, true, false]);
});
