import { ReactFlowProvider } from "@xyflow/react";
import { useCallback, useEffect } from "react";
import { useUserComponents } from "./store/userComponents";
import { useWorkspaceStore } from "./store/workspace";
import { useDevServerStatus, useAutoStartDevServer } from "./lib/workspace-ops";
import { useFrameLayouts, usePlaceFrames } from "./lib/frame-layout-ops";
import type { FrameLayoutData } from "./lib/api";
import { cn } from "./lib/utils";
import { Canvas, useFocusComponent, type FrameLayer } from "./canvas/Canvas";
import { CanvasToolbar } from "./components/CanvasToolbar";
import { pressTakesFocus } from "./keys/react";
import { CanvasFind } from "./canvas-find/CanvasFind";
import { OnboardingList } from "./onboarding/OnboardingList";
import { renderFrameInspector } from "./inspector/FrameInspector";
import { InspectorControls } from "./inspector/InspectorControls";
import { keepSelectionIn } from "./inspector/bridge";
import { CommentFlow, renderFrameComments } from "./comments/CommentFlow";
import { CommentControls } from "./comments/CommentControls";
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

// Focus on component when clicked in ComponentPanel
const FocusRequestedComponent = () => {
  const focusComponent = useFocusComponent();
  const focusComponentName = useWorkspaceStore((s) => s.focusComponentName);
  const setFocusComponentName = useWorkspaceStore((s) => s.setFocusComponentName);

  useEffect(() => {
    if (focusComponentName) {
      focusComponent(focusComponentName, useWorkspaceStore.getState().focusJump ? { duration: 0 } : undefined);
      setFocusComponentName(null);
    }
  }, [focusComponentName, focusComponent, setFocusComponentName]);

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

const WorkspaceCanvas = ({
  workspaceId,
  userComponents,
  port,
  savedLayouts,
  className,
}: {
  workspaceId: string;
  userComponents: { name: string }[];
  port: number;
  savedLayouts: FrameLayoutData[] | undefined;
  className?: string;
}) => {
  // Inspect and Comment pick in the frames themselves.
  const picking = useCanvasTool() !== "pointer";
  const onFrameActivity = useCanvasThumbnail(workspaceId);
  const dashboardShown = useWorkspaceStore((s) => s.dashboardShown);

  const frameUrl = useCallback(
    (componentName: string) =>
      `https://localhost:${port}/preview?componentName=${encodeURIComponent(componentName)}`,
    [port],
  );

  // A deleted component's frame leaves the canvas, and its selection with it.
  useEffect(() => keepSelectionIn(new Set(userComponents.map((c) => c.name))), [userComponents]);

  const placeFrames = usePlaceFrames(workspaceId);

  const empty = userComponents.length === 0;

  return (
    <Canvas
      components={userComponents}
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
      keysOff={dashboardShown}
      className={className}
    >
      <FocusRequestedComponent />
      <CanvasEditing key={workspaceId} workspaceId={workspaceId} />
      {empty ? (
        // No frames (a new workspace, or its last one deleted): the
        // onboarding's prompts, each run in the chat. Over the canvas, not in
        // its place, so frames just deleted can still be undone or pasted back.
        <div className="nodrag nopan nowheel absolute inset-0 z-10 flex overflow-auto bg-(--ad-canvas)">
          <OnboardingList className="m-auto" />
        </div>
      ) : (
        <>
          <InspectorControls />
          <CommentControls />
          <CommentFlow />
          <DesignSync />
          <EditBar />
          <ShowPanel />
          <CanvasToolbar />
        </>
      )}
      {/* Mounted with no frames too, so their last query outlives them. */}
      <CanvasFind key={workspaceId} components={userComponents} keysOff={dashboardShown || empty} />
    </Canvas>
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
  const {
    data: userComponents,
    isPending: isComponentsPending,
  } = useUserComponents(activeWorkspaceId);
  const { data: frameLayouts, isPending: isLayoutsPending } =
    useFrameLayouts(activeWorkspaceId);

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

  if (isComponentsPending || isLayoutsPending) {
    return <CanvasPlaceholder subtitle="Loading components..." className={className} />;
  }

  // Only with no list at all: a reload that fails keeps the one it had, and
  // the frames, live and with their state, stay up on it.
  if (!userComponents) {
    return <CanvasPlaceholder subtitle="Error loading components" className={className} />;
  }

  // Not a canvas with nowhere to put its frames: it would line them all up,
  // and save that over where they are.
  if (!frameLayouts) {
    return <CanvasPlaceholder subtitle="Error loading where the frames are" className={className} />;
  }

  // The right panel (Design, Comments) beside the frames. A canvas for each
  // workspace: a frame of the last one's isn't this one's of the same name.
  return (
    <ReactFlowProvider key={activeWorkspaceId}>
      {/* A press here takes the focus from the side panel (keys/react): the
          chat's draft doesn't keep the canvas's keys after a Shift+click. */}
      <div {...pressTakesFocus} className={cn("flex min-w-0", className)}>
        <WorkspaceCanvas
          workspaceId={activeWorkspaceId}
          userComponents={userComponents}
          port={devServer.port}
          savedLayouts={frameLayouts}
          className="min-w-0 flex-1"
        />
        {userComponents.length > 0 && <RightPanel />}
      </div>
    </ReactFlowProvider>
  );
};
