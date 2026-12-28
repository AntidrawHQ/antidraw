// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { err, ok } from "neverthrow";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useWorkspaceStore } from "@/renderer/store/workspace";

// What a reload of the frames' list does to the frames already up: each is a
// live page, and taking it down loses its state. The list and AppCanvas are
// the real ones; what's around them stands in.

const listFrames = vi.hoisted(() => vi.fn());
const canvas = vi.hoisted(() => ({ renders: 0, savedLayouts: undefined as unknown }));
vi.mock("@/renderer/lib/api", () => ({
  listFrames,
  listPages: async () => ok([{ id: "p1", name: "Page 1" }]),
  placeFrames: async () => ok(true),
  getComponentSource: vi.fn(),
  watchAppEvents: vi.fn(),
}));
vi.mock("@/renderer/canvas/Canvas", () => ({
  Canvas: ({ components, savedLayouts }: { components: { name: string }[]; savedLayouts: unknown }) => {
    canvas.renders++;
    canvas.savedLayouts = savedLayouts;
    return components.map((c) => <iframe key={c.name} title={c.name} />);
  },
  useFocusComponent: () => () => {},
}));
vi.mock("@/renderer/design/RightPanel", () => ({ RightPanel: () => null, ShowPanel: () => null }));
vi.mock("@/renderer/lib/workspace-ops", () => ({
  useDevServerStatus: () => ({ data: { running: true, port: 5173 }, isPending: false }),
  useAutoStartDevServer: () => {},
}));
vi.mock("@/renderer/lib/thumbnail", () => ({
  useCanvasThumbnail: () => () => {},
  requestThumbnail: () => {},
  CoversCanvas: () => null,
}));
// What's over the canvas, the same on every page.
vi.mock("@/renderer/components/CanvasToolbar", () => ({ CanvasToolbar: () => null }));
vi.mock("@/renderer/design/EditBar", () => ({ EditBar: () => null }));
vi.mock("@/renderer/design/use-design", () => ({ DesignSync: () => null }));
vi.mock("@/renderer/inspector/bridge", () => ({ keepSelectionIn: () => {}, clearSelection: () => {} }));
vi.mock("@/renderer/lib/analytics", () => ({ track: () => {} }));

const { AppCanvas } = await import("@/renderer/Canvas");
const { onAppEvent } = await import("@/renderer/lib/app-events");
const { placeFrames } = await import("@/renderer/lib/frame-ops");

const failed = err({ status: 500 as const, code: "FS_ERROR", message: "Failed to list components" });
// React hears of a query's result as it lands, not on a later timer: once
// nothing's fetching, the page shows it.
notifyManager.setScheduler((notify) => notify());

let root: Root;
let queryClient: QueryClient;

const loaded = () => act(() => vi.waitFor(() => expect(queryClient.isFetching()).toBe(0)));
const render = async () => {
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <AppCanvas />
      </QueryClientProvider>,
    ),
  );
  await loaded();
};
const reload = async () => {
  await act(async () => onAppEvent(queryClient, { type: "frames.changed", workspaceId: "w" }));
  await loaded();
};
const frames = () => [...document.querySelectorAll("iframe")];

beforeEach(() => {
  listFrames.mockReset();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useWorkspaceStore.setState({ activeWorkspaceId: "w" });
  document.body.innerHTML = `<div id="root"></div>`;
  root = createRoot(document.getElementById("root")!);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  act(() => root.unmount());
  useWorkspaceStore.setState({ activeWorkspaceId: null });
});

it("keeps the frames that are up through a reload, one that fails too", async () => {
  listFrames.mockResolvedValue(ok([{ name: "Card", page: "p1", layout: null }]));
  await render();
  const [card] = frames();
  expect(card).toBeDefined();

  listFrames.mockResolvedValue(failed);
  await reload();
  expect(listFrames).toHaveBeenCalledTimes(2);
  expect(frames()).toEqual([card]);

  listFrames.mockResolvedValue(ok([{ name: "Card", page: "p1", layout: null }, { name: "Menu", page: "p1", layout: null }]));
  await reload();
  expect(frames().map((f) => f.title)).toEqual(["Card", "Menu"]);
  expect(frames()[0]).toBe(card);
});

it("isn't rendered for a move, and has the frames' places as they are when it next is", async () => {
  const card = { name: "Card", page: "p1", layout: null };
  listFrames.mockResolvedValue(ok([card]));
  await render();
  const before = canvas.renders;
  const moved = { componentName: "Card", x: 5, y: 0, width: 100, height: 100 };
  await act(async () => placeFrames(queryClient, "w", "p1", [moved]));
  expect(canvas.renders).toBe(before);

  listFrames.mockResolvedValue(ok([card, { name: "Menu", page: "p1", layout: null }]));
  await reload();
  expect(canvas.renders).toBeGreaterThan(before);
  expect(canvas.savedLayouts).toEqual([moved]);
});

it("says so when there's no list to show", async () => {
  listFrames.mockResolvedValue(failed);
  await render();
  expect(document.body.textContent).toContain("Error loading components");
});

it("has a canvas for each workspace: a frame isn't another's of the same name", async () => {
  listFrames.mockResolvedValue(ok([{ name: "Card", page: "p1", layout: null }]));
  const open = async (activeWorkspaceId: string) => {
    await act(async () => useWorkspaceStore.setState({ activeWorkspaceId }));
    await loaded();
    return frames();
  };
  await render();
  const [others] = await open("other");
  // Its list is there from before: nothing's loading in between.
  const back = await open("w");
  expect(back).toHaveLength(1);
  expect(back[0]).not.toBe(others);
});
