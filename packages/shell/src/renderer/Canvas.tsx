import { ReactFlowProvider, useStoreApi, type Viewport } from "@xyflow/react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { Page } from "@/main/api";
import { usePagesStore } from "./store/pages";
import { useWorkspaceStore } from "./store/workspace";
import type { CommentList } from "./lib/api";
import { usePages } from "./lib/page-ops";
import { openPageOf } from "@/shared/utils/pages";
import { queryKeys } from "./lib/query-keys";
import { useDevServerStatus, useAutoStartDevServer } from "./lib/workspace-ops";
import { useFrameLayouts, useFrameNames, usePlaceFrames } from "./lib/frame-ops";
import { cn } from "./lib/utils";
import { Canvas, useFocusComponent, type FrameLayer, type FrameLayout } from "./canvas/Canvas";
import { CanvasToolbar } from "./components/CanvasToolbar";
import { pressTakesFocus } from "./keys/react";
import { CanvasFind } from "./canvas-find/CanvasFind";
import { OnboardingList } from "./onboarding/OnboardingList";
import { renderFrameInspector } from "./inspector/FrameInspector";
import { InspectorControls } from "./inspector/InspectorControls";
import { keepSelectionIn } from "./inspector/bridge";
import { CommentFlow, renderFrameComments } from "./comments/CommentFlow";
import { CommentControls } from "./comments/CommentControls";
import { closeCommentsOn, useCommentStore } from "./comments/store";
import { useCanvasTool } from "./store/canvas-tool";
import { RightPanel, ShowPanel } from "./design/RightPanel";
import { EditBar } from "./design/EditBar";
import { DesignSync } from "./design/use-design";
import { showCode } from "./design/store";
import { CoversCanvas, useCanvasThumbnail } from "./lib/thumbnail";
import { CanvasEditing } from "./canvas-edit/CanvasEditing";
import { track } from "@/renderer/lib/analytics";

// Over each frame: the tools (the inspector's and the Comment tool's).
const renderFrameLayers: FrameLayer = (frame) => (
  <>
    {renderFrameInspector(frame)}
    {renderFrameComments(frame)}
  </>
);

// Goes to the frame the components list, find, a comment or an agent asks
// for, on the page that's open. One on another page has it opened first
// (WorkspaceCanvas), and `opening` until it is.
const FocusRequestedComponent = ({ opening }: { opening: boolean }) => {
  const focusComponent = useFocusComponent();
  const focusComponentName = useWorkspaceStore((s) => s.focusComponentName);
  const setFocusComponentName = useWorkspaceStore((s) => s.setFocusComponentName);

  useEffect(() => {
    if (!focusComponentName || opening) return;
    let cancelled = false;
    // Once the effects are done: this can be mounted with its page, and
    // StrictMode then runs them all twice, with React Flow's store emptied in
    // between, and what it was asked before that with it.
    queueMicrotask(() => {
      if (cancelled) return;
      focusComponent(focusComponentName, useWorkspaceStore.getState().focusJump ? { duration: 0 } : undefined);
      setFocusComponentName(null);
    });
    return () => {
      cancelled = true;
    };
  }, [focusComponentName, opening, focusComponent, setFocusComponentName]);

  return null;
};

const trackRefresh = () => track("frame_refreshed");
const seeCode = (componentName: string) => {
  track("frame_code_viewed");
  showCode(componentName);
};

const openFullscreen = (url: string) => {
  track("frame_opened_in_window");
  window.electronAPI.openPreviewWindow(url, useWorkspaceStore.getState().activeWorkspaceId ?? undefined);
};

// The frames' size menu. It covers the canvas while it's open, so the
// workspace's thumbnail isn't taken with it showing.
const SIZE_MENU = { Covers: CoversCanvas };

// How long a page's frames stay loaded once another page is open.
const UNLOAD_AFTER_MS = 15 * 60_000;

type WorkspaceFrame = { name: string; page: string };

// One page's canvas: the open one, or one that was, hidden under it with its
// frames as they were left. Hidden, it only shows what main says of its
// frames: the keys, the comments and the edits are the open page's.
const PageCanvas = ({
  workspaceId,
  page,
  open,
  frames,
  port,
  savedLayouts,
  opening,
  views,
  onUnload,
}: {
  workspaceId: string;
  page: string;
  open: boolean;
  // The workspace's, on every page.
  frames: WorkspaceFrame[];
  port: number;
  savedLayouts: FrameLayout[] | undefined;
  opening: boolean;
  // Where the view was on each page unloaded since the workspace opened.
  views: Map<string, Viewport>;
  onUnload: (page: string) => void;
}) => {
  // Inspect and Comment pick in the frames themselves.
  const picking = useCanvasTool() !== "pointer";
  const onFrameActivity = useCanvasThumbnail(workspaceId, open);
  const dashboardShown = useWorkspaceStore((s) => s.dashboardShown);
  const components = useMemo(() => frames.filter((f) => f.page === page), [frames, page]);

  const frameUrl = useCallback(
    (componentName: string) =>
      `https://localhost:${port}/preview?componentName=${encodeURIComponent(componentName)}`,
    [port],
  );

  const placeFrames = usePlaceFrames(workspaceId, page);

  const [initialView] = useState(() => views.get(page));
  const store = useStoreApi();
  // In a layout effect, and here rather than in the canvas: React Flow empties
  // its store as it goes, and a parent's cleanup comes before its children's.
  useLayoutEffect(
    () => () => {
      const { transform, fitViewQueued } = store.getState();
      // A view still to be fitted isn't one to go back to.
      if (!fitViewQueued) views.set(page, { x: transform[0], y: transform[1], zoom: transform[2] });
    },
    [store, views, page],
  );

  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => onUnload(page), UNLOAD_AFTER_MS);
    return () => clearTimeout(timer);
  }, [open, page, onUnload]);

  return (
    <Canvas
      components={components}
      savedLayouts={savedLayouts}
      frameUrl={frameUrl}
      onLayoutsChange={placeFrames}
      onFrameActivity={onFrameActivity}
      onFullscreen={openFullscreen}
      onSeeCode={seeCode}
      sizeMenu={SIZE_MENU}
      onRefresh={trackRefresh}
      frameLayer={renderFrameLayers}
      framesTakePointer={picking}
      keysOff={dashboardShown || !open}
      hidden={!open}
      initialView={initialView}
      className="absolute inset-0"
    >
      {open && (
        <>
          <FocusRequestedComponent opening={opening} />
          <CanvasEditing workspaceId={workspaceId} page={page} />
          {frames.length > 0 && <CommentFlow />}
        </>
      )}
    </Canvas>
  );
};

// A workspace's canvases, one for each page that has been open lately, and
// what's over them, the same on every page.
const WorkspaceCanvas = ({
  workspaceId,
  pages,
  frames,
  port,
  savedLayouts,
  className,
}: {
  workspaceId: string;
  pages: Page[];
  frames: WorkspaceFrame[];
  port: number;
  savedLayouts: FrameLayout[] | undefined;
  className?: string;
}) => {
  const queryClient = useQueryClient();
  const dashboardShown = useWorkspaceStore((s) => s.dashboardShown);
  const picked = usePagesStore((s) => s.picked[workspaceId]);
  const openPage = openPageOf(pages, picked).id;

  // The pages loaded: the open one, and those hidden since, until each has
  // been for long enough. In the order they were opened, not the pages' own:
  // a canvas that moves in the document has its frames load again.
  const [loaded, setLoaded] = useState([openPage]);
  if (!loaded.includes(openPage)) setLoaded([...loaded, openPage]);
  const unload = useCallback((page: string) => setLoaded((loaded) => loaded.filter((p) => p !== page)), []);
  const [views] = useState(() => new Map<string, Viewport>());

  // A frame to go to that's on another page: that page is opened, and the
  // frame there at once, with no flight from wherever its view was.
  const focusName = useWorkspaceStore((s) => s.focusComponentName);
  const focusPage = frames.find((f) => f.name === focusName)?.page;
  const opening = focusPage !== undefined && focusPage !== openPage;
  useEffect(() => {
    if (!opening) return;
    useWorkspaceStore.getState().setFocusComponentName(focusName, true);
    usePagesStore.getState().openPage(workspaceId, focusPage);
  }, [opening, focusName, focusPage, workspaceId]);

  // The selection inside a frame, and an open comment, are the open page's: on
  // a frame left behind on another, they go. (So does a selection in one
  // that's deleted.) Before the page's own effects, which show the comment
  // that's open.
  useLayoutEffect(() => {
    const on = (is: boolean) => new Set(frames.filter((f) => (f.page === openPage) === is).map((f) => f.name));
    keepSelectionIn(on(true));
    const list = queryClient.getQueryData<CommentList>(queryKeys.comments.byWorkspace(workspaceId));
    const frameOf = (id: number) => list?.comments.find((c) => c.id === id)?.componentName;
    closeCommentsOn(on(false), frameOf);
  }, [frames, openPage, queryClient, workspaceId]);

  // Whether a frame is on the canvas is whether it's on any page: going to it
  // opens its page.
  useEffect(() => {
    const names = new Set(frames.map((f) => f.name));
    useCommentStore.setState({ onCanvas: (frame) => names.has(frame) });
    return () => useCommentStore.setState({ onCanvas: () => false });
  }, [frames]);

  const empty = frames.length === 0;

  return (
    <div className={cn("relative isolate", className)}>
      {loaded
        .filter((page) => pages.some((p) => p.id === page))
        .map((page) => (
          <ReactFlowProvider key={page}>
            <PageCanvas
              workspaceId={workspaceId}
              page={page}
              open={page === openPage}
              frames={frames}
              port={port}
              savedLayouts={savedLayouts}
              opening={opening}
              views={views}
              onUnload={unload}
            />
          </ReactFlowProvider>
        ))}
      {empty ? (
        // No frames on any page (a new workspace, or its last one deleted): the
        // onboarding's prompts, each run in the chat. Over the canvas, not in
        // its place, so frames just deleted can still be undone or pasted back.
        <div className="absolute inset-0 z-10 flex overflow-auto bg-(--ad-canvas)">
          <OnboardingList className="m-auto" />
        </div>
      ) : (
        <>
          <InspectorControls />
          <CommentControls />
          <DesignSync />
          <EditBar />
          <ShowPanel />
          <CanvasToolbar />
        </>
      )}
      {/* Mounted with no frames too, so their last query outlives them. */}
      <CanvasFind components={frames} keysOff={dashboardShown || empty} />
    </div>
  );
};

type CanvasPlaceholderProps = {
  subtitle: string;
  className?: string;
};

const CanvasPlaceholder = ({ subtitle, className }: CanvasPlaceholderProps) => (
  <div className={cn("flex-1 flex items-center justify-center bg-(--ad-canvas) relative", className)}>
    <div className="text-center z-10">
      <div className="text-sm text-(--ad-text-2)">Canvas</div>
      <div className="text-[11px] text-(--ad-text-4)">{subtitle}</div>
    </div>
  </div>
);

type AppCanvasProps = {
  className?: string;
};

export const AppCanvas = ({ className }: AppCanvasProps) => {
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);

  // Auto-start dev server when workspace is selected
  useAutoStartDevServer(activeWorkspaceId);

  const { data: devServer, isPending: isDevServerPending } =
    useDevServerStatus(activeWorkspaceId);
  const { data: frames, isPending: areFramesPending } = useFrameNames(activeWorkspaceId);
  const { data: pages, isPending: arePagesPending } = usePages(activeWorkspaceId);
  const { data: frameLayouts } = useFrameLayouts(activeWorkspaceId);

  if (!activeWorkspaceId) {
    return <CanvasPlaceholder subtitle="No workspace selected" className={className} />;
  }

  if (!devServer?.running) {
    return (
      <CanvasPlaceholder
        subtitle={isDevServerPending ? "Checking dev server..." : "Dev server not running"}
        className={className}
      />
    );
  }

  if (areFramesPending || arePagesPending) {
    return <CanvasPlaceholder subtitle="Loading components..." className={className} />;
  }

  // Only with no list at all: a reload that fails keeps the one it had, and
  // the frames, live and with their state, stay up on it.
  if (!frames || !pages) {
    return <CanvasPlaceholder subtitle="Error loading components" className={className} />;
  }

  // The right panel (Design, Comments) beside the frames. A canvas for each
  // workspace: a frame of the last one's isn't this one's of the same name.
  return (
    // A press here takes the focus from the side panel (keys/react): the
    // chat's draft doesn't keep the canvas's keys after a Shift+click.
    <div key={activeWorkspaceId} {...pressTakesFocus} className={cn("flex min-w-0", className)}>
      <WorkspaceCanvas
        workspaceId={activeWorkspaceId}
        pages={pages}
        frames={frames}
        port={devServer.port}
        savedLayouts={frameLayouts}
        className="min-w-0 flex-1"
      />
      {frames.length > 0 && <RightPanel />}
    </div>
  );
};
