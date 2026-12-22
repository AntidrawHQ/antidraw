// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installKeys, resetKeys } from "@/renderer/keys/dispatcher";
import { useWorkspaceStore } from "@/renderer/store/workspace";

// The workspace view's keys, as App mounts them (WorkspaceKeys): what's around
// the canvas stands in, as only the keys are under test. jsdom isn't a Mac,
// so Mod is Ctrl.

vi.mock("@/renderer/Canvas", () => ({ AppCanvas: () => <div role="menu" tabIndex={-1} id="menu" /> }));
vi.mock("@/renderer/IconStrip", () => ({ IconStrip: () => null }));
vi.mock("@/renderer/SidePanel", () => ({ SidePanel: () => <textarea id="composer" /> }));
vi.mock("@/renderer/dashboard/Dashboard", () => ({ Dashboard: () => null }));
vi.mock("@/renderer/published/PublishedViewer", () => ({ PublishedViewer: () => null }));
vi.mock("@/renderer/lib/workspace-ops", () => ({ useAutoSelectWorkspace: () => {} }));
vi.mock("@/renderer/lib/claude-code-ops", () => ({ useConversationSubscription: () => {} }));
vi.mock("@/renderer/lib/outside-agent", () => ({ useOutsideAgent: () => {} }));
vi.mock("@/renderer/published/open-shared", () => ({ useOpenShared: () => {} }));
vi.mock("@/renderer/lib/analytics", () => ({ track: () => {} }));

const { default: App } = await import("@/renderer/App");

let root: Root;
let uninstall = () => {};

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  resetKeys("windows");
  uninstall = installKeys();
  useWorkspaceStore.setState({ sidePanelOpen: true, uiHidden: false, dashboardShown: false, publishedSite: null });
  document.body.innerHTML = `<div id="root"></div>`;
  root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(<App />));
});

afterEach(() => {
  act(() => root.unmount());
  uninstall();
  useWorkspaceStore.setState({ sidePanelOpen: true, uiHidden: false, dashboardShown: false, publishedSite: null });
});

// Ctrl+B pressed where the focus is (on `id`, if given): whether the side panel flipped.
const ctrlB = (id?: string) => {
  if (id) document.getElementById(id)!.focus();
  const before = useWorkspaceStore.getState().sidePanelOpen;
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true, cancelable: true }),
  );
  const flipped = useWorkspaceStore.getState().sidePanelOpen !== before;
  if (flipped) useWorkspaceStore.setState({ sidePanelOpen: before });
  return flipped;
};

it("folds the side panel from anywhere in the workspace: nothing focused, the chat's draft, a menu", () => {
  expect([ctrlB(), ctrlB("composer"), ctrlB("menu")]).toEqual([true, true, true]);
});

it("leaves Ctrl+B alone under the dashboard, and with a published site in the workspace's place", async () => {
  await act(async () => useWorkspaceStore.setState({ dashboardShown: true }));
  const underDashboard = ctrlB();
  await act(async () => useWorkspaceStore.setState({ dashboardShown: false, publishedSite: { id: "s" } as never }));
  expect({ underDashboard, published: ctrlB() }).toEqual({ underDashboard: false, published: false });
});
