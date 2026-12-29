// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactFlowProvider, useStoreApi } from "@xyflow/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// When main's news of a workspace has its thumbnail taken: the real hook and
// events, on a canvas of one frame whose load the test says.

vi.mock("@/renderer/lib/api", () => ({ watchAppEvents: vi.fn() }));

const { onAppEvent } = await import("@/renderer/lib/app-events");
const { flushThumbnail, useCanvasThumbnail } = await import("@/renderer/lib/thumbnail");

const captureThumbnail = vi.fn(async () => {});
const queryClient = new QueryClient();
let root: Root;
let frameLoaded: () => void;

const Workspace = ({ id }: { id: string }) => {
  const store = useStoreApi();
  const onFrameActivity = useCanvasThumbnail(id);
  useEffect(() => {
    store.setState({ domNode: document.createElement("div") });
    frameLoaded = onFrameActivity;
  }, [store, onFrameActivity]);
  return null;
};
const show = (id: string) =>
  act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <ReactFlowProvider initialNodes={[{ id: "Card", position: { x: 0, y: 0 }, data: {} }]}>
          <Workspace id={id} />
        </ReactFlowProvider>
      </QueryClientProvider>,
    ),
  );
const framesChanged = (workspaceId: string) => onAppEvent(queryClient, { type: "frames.changed", workspaceId });

beforeEach(async () => {
  vi.useFakeTimers();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("electronAPI", { captureThumbnail });
  captureThumbnail.mockClear();
  root = createRoot(document.createElement("div"));
  await show("w");
});

afterEach(() => {
  act(() => root.unmount());
  queryClient.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("takes none before a frame has loaded, on leaving or later", async () => {
  framesChanged("w");
  await flushThumbnail();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(captureThumbnail).not.toHaveBeenCalled();
});

it("takes one on leaving once a frame has loaded", async () => {
  frameLoaded();
  await vi.advanceTimersByTimeAsync(1000);
  expect(captureThumbnail).toHaveBeenCalledTimes(1);

  framesChanged("w");
  await flushThumbnail();
  expect(captureThumbnail).toHaveBeenCalledTimes(2);
});

it("waits for a frame again in the next workspace", async () => {
  frameLoaded();
  await show("w2");
  framesChanged("w2");
  await flushThumbnail();
  expect(captureThumbnail).not.toHaveBeenCalled();
});
