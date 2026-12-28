import {
  ReactFlow,
  useNodesState,
  useReactFlow,
  useStore,
  useStoreApi,
  type Node,
  type NodeTypes,
  type NodeProps,
  type NodeChange,
  type Viewport,
  NodeResizer,
  SelectionMode,
  MiniMap,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./canvas.css";
import {
  createContext,
  memo,
  useContext,
  useMemo,
  useState,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/renderer/lib/utils";
import { useTheme } from "@/renderer/lib/theme";
import { useMountEffect } from "@/renderer/hooks/use-mount-effect";
import { PrioritySemaphore } from "./semaphore";
import { PillToggleToolbar } from "./PillToggleToolbar";
import { clampSize, type FrameSize } from "./frame-size";

// The canvas is shared by the shell and the published viewer, so nothing in
// this folder reaches for the shell's API, stores or Electron: whatever differs
// between the two comes in through props.

export type FrameLayout = {
  componentName: string;
  x: number;
  y: number;
  width: number;
  height: number;
  // Its size was set in its toolbar's size menu: what its component reports
  // of its own size no longer changes it. Absent: false.
  sized?: boolean;
  // Its height hugs its component's content (the menu's Auto), as the frame
  // reports it (component-content-size). Absent: false.
  autoHeight?: boolean;
};

// The React Flow node that holds a component's frame.
export const frameNodeId = (componentName: string) => `${componentName}-1`;

// A move the user made, of one frame.
export type FrameMove = {
  componentName: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
};

// For a host that edits the canvas (the shell's copy, paste and undo), from
// inside it: useCanvasControls in the canvas's children.
export type CanvasControls = {
  // Puts frames where they're told and saves it, without telling the move
  // listeners: an undo's own move isn't one to undo.
  moveFrames: (positions: { componentName: string; x: number; y: number }[]) => void;
  // Tells the move listeners of a move still being made (a run of arrow keys)
  // now, before an undo, which comes after it.
  flushMoves: () => void;
  // Each move the user makes, once it ends. Gives back an unsubscribe.
  onFramesMoved: (listener: (moves: FrameMove[]) => void) => () => void;
};

const CanvasControlsContext = createContext<CanvasControls | null>(null);

export const useCanvasControls = () => {
  const controls = useContext(CanvasControlsContext);
  if (!controls) throw new Error("useCanvasControls must be used inside the Canvas");
  return controls;
};

// How long after its last arrow key a move by the keys ends.
const MOVE_SETTLE_MS = 300;

// Pans and zooms the canvas to one component's frame. For the host's own
// controls (a component list, a "View" button): call it inside the same
// ReactFlowProvider as the canvas.
// It flies there; `{ duration: 0 }` jumps.
export const useFocusComponent = () => {
  const reactFlow = useReactFlow();
  return useCallback(
    (componentName: string, { duration = 300 }: { duration?: number } = {}) => {
      reactFlow.fitView({
        nodes: [{ id: frameNodeId(componentName) }],
        duration,
        padding: 0.3,
      });
    },
    [reactFlow],
  );
};

// Touch screens (a phone opening a published canvas) have no wheel or middle
// button to pan with, so a drag on the background pans instead of drawing a
// selection box.
const coarsePointer = window.matchMedia("(pointer: coarse)");
const useCoarsePointer = () =>
  useSyncExternalStore(
    (onChange) => {
      coarsePointer.addEventListener("change", onChange);
      return () => coarsePointer.removeEventListener("change", onChange);
    },
    () => coarsePointer.matches,
  );

// Per-frame actions reach the node renderers through context rather than node
// data, so nodeTypes can stay module-level (see below).
type FrameActions = {
  onFullscreen: (url: string) => void;
  // Without it, frames have no size menu.
  onFrameSize?: (id: string, update: (size: FrameSize) => FrameSize) => void;
  // Rendered in the size menu while it's open (CanvasProps' sizeMenu).
  MenuCovers?: ComponentType;
  onSeeCode?: (componentName: string) => void;
  onRefresh?: () => void;
  frameLayer?: FrameLayer;
  framesTakePointer?: boolean;
  onFrameActivity?: () => void;
  readOnly?: boolean;
};

// Drawn over a frame's preview, for a host's own tools (the shell's
// inspector). It gets the iframe once there is one.
export type FrameLayer = (frame: {
  componentName: string;
  iframe: HTMLIFrameElement | null;
}) => ReactNode;

const FrameActionsContext = createContext<FrameActions>({
  onFullscreen: () => {},
});

// The frames' toolbars share one layer over the canvas. A pan moves the
// layer: one style write. A zoom writes each toolbar's place (its frame's
// corner, at the new zoom) straight to its element. Neither renders a
// toolbar: one renders with its frame's node, which a pan or zoom doesn't
// render. React Flow's NodeToolbar renders, and writes its place, for every
// toolbar on every step of a move.
const ToolbarLayerContext = createContext<HTMLDivElement | null>(null);

// Above the frame's top left corner (x, y on the canvas), 8px clear of it at
// any zoom. Not a CSS variable for the zoom: changing one restyles every
// element under the layer, toolbars' insides included.
const toolbarTransform = (x: number, y: number, zoom: number) =>
  `translate(${x * zoom}px, ${y * zoom}px) translateY(calc(-100% - 8px))`;

// A frame's name takes no more than its frame's width on screen (the rest cut
// with an ellipsis, canvas.css), so zoomed out, names don't run over each
// other. Under this, a letter and an ellipsis at most would show, which say
// nothing: the name is hidden.
const MIN_TOOLBAR_WIDTH = 24;
const toolbarWidth = (width: number, zoom: number) => width * zoom;
const toolbarHidden = (px: number) => (px < MIN_TOOLBAR_WIDTH ? "hidden" : "");

// Sizes a frame's toolbar to its frame on screen or, with no width, lets it
// take what it needs. The one writer of its width and visibility, for its
// render and for the layer's zoom alike: a style prop would leave them as the
// zoom last wrote them, React comparing with its own last render, not them.
const sizeToolbar = (toolbar: HTMLElement, width: number | undefined, zoom: number) => {
  if (width === undefined) {
    toolbar.style.width = "";
    toolbar.style.visibility = "";
    return;
  }
  const px = toolbarWidth(width, zoom);
  toolbar.style.width = `${px}px`;
  toolbar.style.visibility = toolbarHidden(px);
};

const FrameToolbar = ({
  id,
  x,
  y,
  width,
  zIndex,
  children,
}: {
  id: string;
  x: number;
  y: number;
  // The frame's width on the canvas; none for a toolbar that takes what it
  // needs (a selected frame's, its buttons out).
  width: number | undefined;
  zIndex: number;
  children: ReactNode;
}) => {
  const layer = useContext(ToolbarLayerContext);
  const store = useStoreApi();
  const ref = useRef<HTMLDivElement>(null);
  // Before the paint, and only when its width changes (a resize, a select):
  // a zoom resizes it in the layer, without a render.
  useLayoutEffect(() => {
    if (ref.current) sizeToolbar(ref.current, width, store.getState().transform[2]);
  }, [layer, width, store]);
  if (!layer) return null;
  // nokey: keys pressed in it (arrows through its menus, Enter, Escape) are
  // its own, not React Flow's for its frame's node, which they reach through
  // the portal.
  return createPortal(
    <div
      ref={ref}
      className="react-flow__node-toolbar canvas-frame-toolbar nodrag nopan nokey"
      data-id={id}
      // For the layer, which places and sizes it again when the zoom changes.
      data-x={x}
      data-y={y}
      data-w={width}
      style={{
        transform: toolbarTransform(x, y, store.getState().transform[2]),
        zIndex: zIndex + 1,
      }}
    >
      {children}
    </div>,
    layer,
  );
};

// The window's own element that had the focus last (the chat's box, a
// panel's field), outside the frames: where a frame that takes the focus by
// itself gives it back, so what the user was typing keeps going there. None
// once the focus left it for the page itself (a press on the canvas): then
// the window has it, and the canvas's keys.
let shellFocus: HTMLElement | null = null;
let trackingShellFocus = false;
const trackShellFocus = () => {
  if (trackingShellFocus) return;
  trackingShellFocus = true;
  document.addEventListener(
    "focusin",
    (e) => {
      if (e.target instanceof HTMLElement && !(e.target instanceof HTMLIFrameElement)) shellFocus = e.target;
    },
    true,
  );
  document.addEventListener(
    "focusout",
    (e) => {
      const left = e.target;
      // Into a frame, it's still the one to give back to; settled after this event.
      setTimeout(() => {
        if (shellFocus === left && document.activeElement === document.body) shellFocus = null;
      });
    },
    true,
  );
};

// The focus out of a frame: to the window's element that had it before, when
// it's still there to take it, or else to the window.
const takeFocusFrom = (iframe: HTMLIFrameElement) => {
  iframe.blur();
  const to = shellFocus;
  if (to?.isConnected) to.focus({ preventScroll: true });
  if (!to || document.activeElement !== to) window.focus();
};

type IframeNodeProps = {
  componentName: string;
  url: string | undefined;
  selected: boolean;
  onLoad?: () => void;
};

const IframeNode = memo(({ componentName, url, selected, onLoad }: IframeNodeProps) => {
  const [isResizing, setIsResizing] = useState(false);
  const [interactionMode, setInteractionMode] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [iframe, setIframe] = useState<HTMLIFrameElement | null>(null);
  const { frameLayer, framesTakePointer, readOnly } = useContext(FrameActionsContext);
  const setIframeRef = useCallback((el: HTMLIFrameElement | null) => {
    iframeRef.current = el;
    setIframe(el);
  }, []);

  // Exit interaction mode when node is deselected
  useEffect(() => {
    if (!selected) {
      setInteractionMode(false);
    }
  }, [selected]);

  // A frame's page can take the focus by itself (an input that autofocuses as
  // it loads), and the keys would go to it: none of the window's shortcuts
  // would work until a click took the focus back. Only a frame in use (in
  // interaction mode, or under the inspector) keeps it; any other gives it
  // back to where it was taken from (see shellFocus).
  const inUse = interactionMode || !!framesTakePointer;
  const inUseRef = useRef(inUse);
  inUseRef.current = inUse;
  useEffect(() => {
    if (!iframe) return;
    trackShellFocus();
    const giveBack = () => {
      if (inUseRef.current || document.activeElement !== iframe) return;
      takeFocusFrom(iframe);
    };
    // The window's blur is the focus going into a frame (or to another app,
    // when nothing here has it): after it, it's settled where it went.
    const onBlur = () => setTimeout(giveBack);
    const onLoad = () => setTimeout(giveBack);
    window.addEventListener("blur", onBlur);
    iframe.addEventListener("load", onLoad);
    giveBack();
    return () => {
      window.removeEventListener("blur", onBlur);
      iframe.removeEventListener("load", onLoad);
    };
  }, [iframe]);
  // Leaving interaction mode, the frame gives the focus back too: to the
  // window, as the user was on the canvas, not to a field they left before.
  useEffect(() => {
    if (!inUse && iframe && document.activeElement === iframe) {
      shellFocus = null;
      takeFocusFrom(iframe);
    }
  }, [inUse, iframe]);

  const handleDoubleClick = useCallback(() => {
    setInteractionMode(true);
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape" && interactionMode) {
        setInteractionMode(false);
        // Handled: React Flow's own Escape on a frame (deselecting it) and a
        // host's (the shell's, clearing the selection) wait for the next.
        e.preventDefault();
        e.stopPropagation();
      }
    },
    [interactionMode],
  );

  // Use a class-based approach for resizing to avoid re-renders
  const handleResizeStart = useCallback(() => {
    setIsResizing(true);
    iframeRef.current?.classList.add("resizing");
  }, []);

  const handleResizeEnd = useCallback(() => {
    setIsResizing(false);
    iframeRef.current?.classList.remove("resizing");
  }, []);

  return (
    <div
      className="iframe-node-container h-full w-full"
      tabIndex={0}
      // Its Escape, while interactive, is its own: a host's keys (the shell's
      // keymap) leave a key a focused element names here to it.
      data-owns-keys={interactionMode ? "Escape" : undefined}
      onKeyDown={handleKeyDown}
    >
      <NodeResizer
        isVisible={selected && !readOnly}
        handleClassName="!w-3 !h-3"
        onResizeStart={handleResizeStart}
        onResizeEnd={handleResizeEnd}
      />

      {/* Iframe wrapper with overflow-hidden to clip iframe content */}
      <div className="absolute inset-0 overflow-hidden">
        {url ? (
          <iframe
            ref={setIframeRef}
            src={url}
            className="iframe-content h-full w-full border-0"
            sandbox="allow-scripts allow-same-origin"
            onLoad={onLoad}
          />
        ) : (
          <div className="flex items-center justify-center h-full bg-neutral-900 light:bg-white">
            <span className="text-xs text-(--ad-text-4)">Loading...</span>
          </div>
        )}
      </div>

      {/* Overlay on top of iframe - blocks events when not in interaction mode */}
      {!interactionMode && !framesTakePointer && (
        <div
          className={cn("absolute inset-0 z-10", readOnly ? "cursor-default" : "cursor-grab")}
          onDoubleClick={handleDoubleClick}
        />
      )}

      {frameLayer?.({ componentName, iframe })}
    </div>
  );
});

// Node data type for iframe nodes
type IframeNodeData = {
  url: string;
  componentName: string;
  // As in FrameLayout.
  sized?: boolean;
  autoHeight?: boolean;
};

// Define node type alias for better type inference
type IframeReactFlowNode = Node<IframeNodeData, "iframe">;

// A frame's node, for a host reading the canvas's (useReactFlow).
export type FrameNode = IframeReactFlowNode;

// How many frames load at once. The frames nearest the middle of the view
// go first, and a frame in view holds its place until its component has
// rendered (its first component-size message) or failed to (component-failed),
// not just until its page has loaded: the page's load comes before the
// component's own code is fetched and run, which is most of the work.
const frameLoads = new PrioritySemaphore(10);
// Each loading frame's release, for the message that says it rendered or failed.
const frameRendered = new Map<string, () => void>();
// A frame that sends neither (its component's code never arrives, or its
// runtime is from before component-failed) gives its place up this long after
// its page loads.
const RENDER_TIMEOUT_MS = 4000;

// How far a frame's middle is from the view's, in screen pixels.
const distanceFromView = (
  state: { nodeLookup: Map<string, { internals: { positionAbsolute: { x: number; y: number } }; measured?: { width?: number; height?: number } }>; transform: [number, number, number]; width: number; height: number },
  id: string,
) => {
  const node = state.nodeLookup.get(id);
  if (!node) return Infinity;
  const [tx, ty, zoom] = state.transform;
  const x = (node.internals.positionAbsolute.x + (node.measured?.width ?? 0) / 2) * zoom + tx;
  const y = (node.internals.positionAbsolute.y + (node.measured?.height ?? 0) / 2) * zoom + ty;
  return Math.hypot(x - state.width / 2, y - state.height / 2);
};

// Whether any of a frame is in the view. One that isn't doesn't render until
// it is (Chromium holds back frames out of view), so waiting for it to would
// hold its place for nothing.
const inView = (
  state: Parameters<typeof distanceFromView>[0],
  id: string,
) => {
  const node = state.nodeLookup.get(id);
  if (!node) return false;
  const [tx, ty, zoom] = state.transform;
  const left = node.internals.positionAbsolute.x * zoom + tx;
  const top = node.internals.positionAbsolute.y * zoom + ty;
  const right = left + (node.measured?.width ?? 0) * zoom;
  const bottom = top + (node.measured?.height ?? 0) * zoom;
  return right > 0 && bottom > 0 && left < state.width && top < state.height;
};

// Wrapper component that React Flow renders - defined OUTSIDE component to prevent recreation
const IframeNodeRenderer = ({
  id,
  data,
  selected,
  positionAbsoluteX,
  positionAbsoluteY,
  width,
  zIndex,
}: NodeProps<IframeReactFlowNode>) => {
  const [url, setUrl] = useState<string | undefined>(undefined);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const releaseRef = useRef<(() => void) | null>(null);
  // Only a selected node asks: each of them counting every node on each
  // store change (every step of a zoom) is frames × frames.
  const multiSelected = useStore((s) => selected && s.nodes.filter((n) => n.selected).length > 1);
  // The one frame selected: its toolbar opens, its whole name and its buttons.
  const solo = selected && !multiSelected;
  const { onFullscreen, onSeeCode, onRefresh, onFrameActivity, onFrameSize, MenuCovers } = useContext(FrameActionsContext);

  const store = useStoreApi();
  useEffect(() => {
    let cancelled = false;

    frameLoads
      .acquire(() => distanceFromView(store.getState(), id))
      .then((release) => {
        if (cancelled) {
          release();
          return;
        }
        releaseRef.current = release;
        frameRendered.set(data.componentName, release);
        setUrl(data.url);
      });

    return () => {
      cancelled = true;
      const release = releaseRef.current;
      releaseRef.current = null;
      release?.();
      // Its own only: on another canvas by now, the component has a new one.
      if (frameRendered.get(data.componentName) === release) frameRendered.delete(data.componentName);
    };
  }, [data.url, data.componentName, id, store]);

  const handleLoad = useCallback(() => {
    const release = releaseRef.current;
    if (release) {
      const flow = store.getState();
      // A hidden canvas's frames don't render either, wherever they are in it.
      if (flow.domNode?.checkVisibility?.() !== false && inView(flow, id)) setTimeout(release, RENDER_TIMEOUT_MS);
      else release();
    }
    onFrameActivity?.();
  }, [onFrameActivity, store, id]);

  const handleRefresh = useCallback(() => {
    onRefresh?.();
    setRefreshCounter((c) => c + 1);
  }, [onRefresh]);

  // The frame's own URL, not the runtime's ?fullscreen=true: that drops the
  // component's preview marker and keeps the frame agent out, and the
  // window's Comment tool needs both.
  const handleFullscreen = useCallback(() => onFullscreen(data.url), [data.url, onFullscreen]);

  const handleSeeCode = useMemo(
    () => (onSeeCode ? () => onSeeCode(data.componentName) : undefined),
    [onSeeCode, data.componentName],
  );

  // The frame's size, for its toolbar's size menu, as "w h": a string, so
  // the node renders only when it changes. Only a selected frame shows the
  // menu, so only it asks.
  const shownSize = useStore((s) => {
    if (!onFrameSize || !selected) return "";
    const node = s.nodeLookup.get(id) as IframeReactFlowNode | undefined;
    return node ? `${Math.round(frameWidth(node))} ${Math.round(frameHeight(node))}` : "";
  });
  const autoHeight = !!data.autoHeight;
  const size = useMemo(() => {
    if (!onFrameSize || !shownSize) return undefined;
    const [w, h] = shownSize.split(" ").map(Number);
    return {
      value: { w: w!, h: autoHeight ? null : h! },
      onChange: (update: (size: FrameSize) => FrameSize) => onFrameSize(id, update),
      huggedHeight: () => clampSize(h!),
      Covers: MenuCovers,
    };
  }, [onFrameSize, shownSize, autoHeight, id, MenuCovers]);

  const iframeUrl = useMemo(() => {
    if (!url) return undefined;
    if (refreshCounter === 0) return url;
    const parsed = new URL(url);
    parsed.searchParams.set("_r", String(refreshCounter));
    return parsed.toString();
  }, [url, refreshCounter]);

  return (
    <>
      <FrameToolbar
        id={id}
        x={positionAbsoluteX}
        y={positionAbsoluteY}
        width={solo ? undefined : width}
        zIndex={zIndex}
      >
        <PillToggleToolbar
          componentName={data.componentName}
          nodeId={id}
          selected={solo}
          onRefresh={handleRefresh}
          onFullscreen={handleFullscreen}
          onSeeCode={handleSeeCode}
          size={size}
        />
      </FrameToolbar>
      <IframeNode
        componentName={data.componentName}
        url={iframeUrl}
        selected={selected}
        onLoad={handleLoad}
      />
    </>
  );
};

// Define nodeTypes at module level - this is critical for React Flow performance
const nodeTypes: NodeTypes = {
  iframe: IframeNodeRenderer,
};

// The minimap's frames: brighter when selected, like their selection outline;
// in light, a grey that's 3:1 on the white map, and the selection's blue
// (theme.css --ad-select). Its viewport's
// outline. Literals, not theme.css's tokens: none is a minimap's colour.
const MINIMAP = {
  dark: { node: "#737373", on: "#a3a3a3", view: "rgba(255, 255, 255, 0.35)" },
  light: { node: "#949494", on: "#236CB6", view: "rgba(0, 0, 0, 0.25)" },
};
const miniMapNodeColor = {
  dark: (node: Node) => (node.selected ? MINIMAP.dark.on : MINIMAP.dark.node),
  light: (node: Node) => (node.selected ? MINIMAP.light.on : MINIMAP.light.node),
};

const miniMapStyle = {
  width: 180,
  height: 120,
  borderRadius: 12,
  overflow: "hidden",
  boxShadow: "var(--ad-float-shadow)",
};

type CanvasComponent = {
  name: string;
};

// Zero-area nodes match every selection box (xyflow's containment check is
// overlappingArea >= width * height, trivially true when the area is 0), so
// dimensions must never collapse to 0. Matches NodeResizer's default minimum.
const MIN_NODE_SIZE = 10;

const clampNodeSize = (size: number) => Math.max(size, MIN_NODE_SIZE);

// What a component reports of its own size (component-size, and its content's
// height for an Auto height) sizes its frame no bigger than this on either
// side: a page tens of thousands of pixels long slows the whole canvas down.
// A size the user sets, by hand or in the size menu, isn't held to it.
const MAX_REPORTED_SIZE = 3840;
const clampReportedSize = (size: number) => Math.min(clampNodeSize(size), MAX_REPORTED_SIZE);

// A frame's size until its component reports its own.
const NEW_FRAME_SIZE = { width: 400, height: 300 };

// The space between frames the canvas places itself.
const FRAME_GAP = 100;

// A resize (by hand, or a component-size message) sets width and height;
// style keeps the size the frame was created with.
const frameWidth = (n: IframeReactFlowNode) =>
  n.width ?? (typeof n.style?.width === "number" ? n.style.width : NEW_FRAME_SIZE.width);
const frameHeight = (n: IframeReactFlowNode) =>
  n.height ?? (typeof n.style?.height === "number" ? n.style.height : NEW_FRAME_SIZE.height);

// Where a frame is, as the host saves it.
export const frameLayoutOf = (n: IframeReactFlowNode): FrameLayout => ({
  componentName: n.data.componentName,
  x: n.position.x,
  y: n.position.y,
  width: frameWidth(n),
  height: frameHeight(n),
  ...(n.data.sized && { sized: true }),
  ...(n.data.autoHeight && { autoHeight: true }),
});

const sameLayout = (a: FrameLayout | undefined, b: FrameLayout) =>
  a !== undefined &&
  a.x === b.x &&
  a.y === b.y &&
  a.width === b.width &&
  a.height === b.height &&
  a.sized === b.sized &&
  a.autoHeight === b.autoHeight;

// A frame where it was saved.
const placedFrame = (
  component: CanvasComponent,
  layout: FrameLayout,
  frameUrl: (componentName: string) => string,
): IframeReactFlowNode => ({
  id: frameNodeId(component.name),
  type: "iframe" as const,
  position: { x: layout.x, y: layout.y },
  style: {
    width: clampNodeSize(layout.width),
    height: clampNodeSize(layout.height),
  },
  data: {
    url: frameUrl(component.name),
    componentName: component.name,
    ...(layout.sized && { sized: true }),
    ...(layout.autoHeight && { autoHeight: true }),
  },
});

const newFrame = (
  component: CanvasComponent,
  frameUrl: (componentName: string) => string,
): IframeReactFlowNode => ({
  id: frameNodeId(component.name),
  type: "iframe" as const,
  // Set by lineUp.
  position: { x: 0, y: 0 },
  style: { ...NEW_FRAME_SIZE },
  data: {
    url: frameUrl(component.name),
    componentName: component.name,
  },
});

// Puts the frames the canvas placed (settling, in the order placed) in a row
// after the rest, a gap apart and level with the rightmost of the rest.
const lineUp = (nodes: IframeReactFlowNode[], settling: string[]) => {
  if (settling.length === 0) return nodes;
  const rightEdge = (n: IframeReactFlowNode) => n.position.x + frameWidth(n);
  const rightmost = nodes
    .filter((n) => !settling.includes(n.id))
    .reduce<IframeReactFlowNode | null>(
      (acc, n) => (!acc || rightEdge(n) > rightEdge(acc) ? n : acc),
      null,
    );
  let x = rightmost ? rightEdge(rightmost) + FRAME_GAP : 100;
  const y = rightmost ? rightmost.position.y : 100;

  const positions = new Map<string, { x: number; y: number }>();
  for (const id of settling) {
    const node = nodes.find((n) => n.id === id);
    if (!node) continue;
    positions.set(id, { x, y });
    x += frameWidth(node) + FRAME_GAP;
  }
  return nodes.map((n) => {
    const position = positions.get(n.id);
    return position && (position.x !== n.position.x || position.y !== n.position.y)
      ? { ...n, position }
      : n;
  });
};

type CanvasProps = {
  components: CanvasComponent[];
  // Where each frame goes: as the canvas opens, and a component that arrives
  // later (a host's paste gives its place here before its file is written).
  // One without a place is lined up after the rest.
  savedLayouts: FrameLayout[] | undefined;
  // The URL a frame loads to preview the component.
  frameUrl: (componentName: string) => string;
  // The frames that moved, were resized or were given a place, where they are
  // now: called on every change (each step of a drag), so a host that saves
  // them waits for a pause. Without it, changes last only as long as the page.
  onLayoutsChange?: (layouts: FrameLayout[]) => void;
  // A frame loaded or reported its size, for a host that waits for the
  // frames to settle (the shell's thumbnail).
  onFrameActivity?: () => void;
  onFullscreen: (url: string) => void;
  // Without it, frames have no See Code button.
  onSeeCode?: (componentName: string) => void;
  // Frames have a size menu in their toolbar, for a host whose frames report
  // their content's height (component-content-size: the shell's frame
  // agent), which an Auto height follows. Its Covers, if any, is rendered in
  // the menu while it's open: a host that captures the canvas (the shell's
  // thumbnail) waits while something is drawn over it. Pass a stable object.
  sizeMenu?: boolean | { Covers?: ComponentType };
  // A frame's Refresh button was pressed, for a host that counts it.
  onRefresh?: () => void;
  frameLayer?: FrameLayer;
  // The frames have the pointer, for a host's tool that picks in them
  // (the shell's inspector): no layer over them takes it.
  framesTakePointer?: boolean;
  // Out of sight (under the shell's dashboard): React Flow's keys, which it
  // listens for on the whole document, are off. Space would be taken from
  // what's on screen.
  keysOff?: boolean;
  // Not the one on screen (another page's canvas is over it): its frames stay
  // loaded, as they were left, but aren't drawn, and nothing in it takes the
  // focus. Its keys are the host's to turn off (keysOff).
  hidden?: boolean;
  // Where the view starts, for a canvas that was up before. Without it, all
  // the frames are fitted in. Read once, as the canvas opens.
  initialView?: Viewport;
  // To look at, not to arrange (the shell's view of a published site): the
  // frames can't be moved, resized or deleted. They're still selected, for
  // their toolbar, and used on a double click.
  readOnly?: boolean;
  className?: string;
  // Rendered inside React Flow, for hosts that drive the viewport (useReactFlow).
  children?: ReactNode;
};

// Must be rendered inside a ReactFlowProvider.
export const Canvas = ({
  components,
  savedLayouts,
  frameUrl,
  onLayoutsChange,
  onFrameActivity,
  onFullscreen,
  onSeeCode,
  sizeMenu,
  onRefresh,
  frameLayer,
  framesTakePointer,
  keysOff = false,
  hidden = false,
  initialView,
  readOnly = false,
  className,
  children,
}: CanvasProps) => {
  // Each canvas its own: React Flow makes the ids of its elements from it.
  const flowId = useId();
  // The minimap's colours, which React Flow takes as props.
  const theme = useTheme();
  // Create initial nodes once on mount, merging saved layouts with defaults
  const initial = useMemo(() => {
    const layoutMap = new Map(
      (savedLayouts ?? []).map((l) => [l.componentName, l]),
    );

    const withLayout: IframeReactFlowNode[] = [];
    const withoutLayout: CanvasComponent[] = [];

    for (const component of components) {
      const saved = layoutMap.get(component.name);
      if (saved) {
        withLayout.push(placedFrame(component, saved, frameUrl));
      } else {
        withoutLayout.push(component);
      }
    }

    // New components continue the row of the rightmost saved frame.
    const settling = withoutLayout.map((component) => frameNodeId(component.name));
    return {
      nodes: lineUp(
        [...withLayout, ...withoutLayout.map((c) => newFrame(c, frameUrl))],
        settling,
      ),
      settling,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes);

  // The frames the canvas placed, in order, until the user picks a frame.
  // Each grows to its component once loaded, so they're lined up again then
  // to keep them from covering each other.
  const settlingRef = useRef(initial.settling);

  // The nodes as last rendered.
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  const onLayoutsChangeRef = useRef(onLayoutsChange);
  onLayoutsChangeRef.current = onLayoutsChange;

  // Where the host has each frame: those it gave a place, at first.
  const toldRef = useRef<Map<string, FrameLayout>>(undefined);
  toldRef.current ??= new Map(
    initial.nodes.filter((n) => !initial.settling.includes(n.id)).map((n) => [n.id, frameLayoutOf(n)]),
  );
  // However a frame came to be where it is, the host is told.
  useEffect(() => {
    const told = toldRef.current!;
    const now = new Map(nodes.map((n) => [n.id, frameLayoutOf(n)]));
    toldRef.current = now;
    const changed = [...now].filter(([id, layout]) => !sameLayout(told.get(id), layout)).map(([, layout]) => layout);
    if (changed.length > 0) onLayoutsChangeRef.current?.(changed);
  }, [nodes]);

  // The user's moves (a drag, or the arrow keys on a focused frame), each
  // told to the host once, when it ends, from where its frames were before it.
  // A drag ends as it's dropped; a run of arrow keys a moment after the last.
  // Where each frame is now comes from the changes themselves: the nodes
  // aren't rendered with a change until after it's told.
  const moveStartRef = useRef(new Map<string, { x: number; y: number }>());
  const moveEndRef = useRef(new Map<string, { x: number; y: number }>());
  const draggingRef = useRef(false);
  const moveTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const moveListenersRef = useRef(new Set<(moves: FrameMove[]) => void>());

  const flushMoves = useCallback(() => {
    clearTimeout(moveTimerRef.current);
    const started = moveStartRef.current;
    const ended = moveEndRef.current;
    if (started.size === 0) return;
    moveStartRef.current = new Map();
    moveEndRef.current = new Map();
    const moves: FrameMove[] = [];
    for (const [id, from] of started) {
      const node = nodesRef.current.find((n) => n.id === id);
      const to = ended.get(id);
      if (!node || !to || (to.x === from.x && to.y === from.y)) continue;
      moves.push({ componentName: node.data.componentName, from, to });
    }
    if (moves.length > 0) for (const listener of moveListenersRef.current) listener(moves);
  }, []);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      clearTimeout(moveTimerRef.current);
    };
  }, []);

  // Each frame's content height as it last reported it, for when its
  // height turns Auto.
  const contentHeightsRef = useRef(new Map<string, number>());

  // Each frame being resized by hand, and its height as the resize began.
  // NodeResizer sends both sides on every move of a resize, and on a drag of
  // a side edge the height is the one the resize began with, whatever the
  // height is now (an Auto height follows the content the new width reflows).
  const resizeStartsRef = useRef(new Map<string, number>());

  const trackMoves = useCallback(
    (changes: NodeChange<IframeReactFlowNode>[]) => {
      // A resize from the top or left edge moves its frame too: that's a resize.
      if (changes.some((c) => c.type === "dimensions" && c.resizing)) return;
      const moves = changes.flatMap((c) => (c.type === "position" && c.position ? [{ ...c, position: c.position }] : []));
      if (moves.length === 0) return;
      const dragging = moves.some((c) => c.dragging);
      // A drag begun while the move before it is still settling: that one
      // ends first, as its own.
      if (dragging && !draggingRef.current) flushMoves();
      for (const c of moves) {
        if (!moveStartRef.current.has(c.id)) {
          // The nodes as last rendered: before this change.
          const node = nodesRef.current.find((n) => n.id === c.id);
          if (node) moveStartRef.current.set(c.id, { ...node.position });
        }
        moveEndRef.current.set(c.id, { ...c.position });
      }
      clearTimeout(moveTimerRef.current);
      if (dragging) {
        draggingRef.current = true;
      } else if (draggingRef.current) {
        draggingRef.current = false;
        flushMoves();
      } else {
        moveTimerRef.current = setTimeout(flushMoves, MOVE_SETTLE_MS);
      }
    },
    [flushMoves],
  );

  const handleNodesChange = useCallback(
    (changes: NodeChange<IframeReactFlowNode>[]) => {
      trackMoves(changes);
      // A height set by hand (NodeResizer's changes say whether it's resizing:
      // the canvas's own don't) isn't Auto any more. A resize of the width
      // only keeps an Auto height, at its content's height.
      const handSized = new Set<string>();
      const resized = changes.map((c) => {
        if (c.type !== "dimensions" || c.resizing === undefined || !c.dimensions) return c;
        const node = nodesRef.current.find((n) => n.id === c.id);
        if (!node) return c;
        const starts = resizeStartsRef.current;
        const start = starts.get(c.id) ?? Math.round(frameHeight(node));
        if (c.resizing) starts.set(c.id, start);
        else starts.delete(c.id);
        if (!node.data.autoHeight) return c;
        if (Math.round(c.dimensions.height) !== start) {
          handSized.add(c.id);
          return c;
        }
        const content = contentHeightsRef.current.get(node.data.componentName);
        return content === undefined
          ? c
          : { ...c, dimensions: { ...c.dimensions, height: clampReportedSize(content) } };
      });
      onNodesChange(resized);
      if (handSized.size > 0) {
        setNodes((nodes) =>
          nodes.map((n) => (handSized.has(n.id) ? { ...n, data: { ...n.data, autoHeight: false } } : n)),
        );
      }

      // Once the user picks a frame (to move it, resize it or use it), it stays
      // put, and so do the rest from then on.
      if (changes.some((c) => c.type === "position" || (c.type === "select" && c.selected))) {
        settlingRef.current = [];
      }
    },
    [onNodesChange, setNodes, trackMoves],
  );

  // The size menu's change to a frame's size. Its size is the one set from
  // then on: the component's own report of its size doesn't change it.
  const resizeFrame = useCallback(
    (id: string, update: (size: FrameSize) => FrameSize) => {
      setNodes((nodes) =>
        nodes.map((n) => {
          if (n.id !== id) return n;
          const next = update({
            w: Math.round(frameWidth(n)),
            h: n.data.autoHeight ? null : Math.round(frameHeight(n)),
          });
          const autoHeight = next.h === null;
          const height =
            next.h === null
              ? clampReportedSize(contentHeightsRef.current.get(n.data.componentName) ?? frameHeight(n))
              : clampSize(next.h);
          return { ...n, width: clampSize(next.w), height, data: { ...n.data, sized: true, autoHeight } };
        }),
      );
    },
    [setNodes],
  );

  const controls = useMemo<CanvasControls>(
    () => ({
      moveFrames: (positions) => {
        flushMoves();
        const ids = new Set(nodesRef.current.map((n) => n.id));
        const changes: NodeChange<IframeReactFlowNode>[] = positions
          .map((p) => ({ id: frameNodeId(p.componentName), type: "position" as const, position: { x: p.x, y: p.y } }))
          .filter((c) => ids.has(c.id));
        if (changes.length === 0) return;
        settlingRef.current = [];
        onNodesChange(changes);
      },
      flushMoves,
      onFramesMoved: (listener) => {
        moveListenersRef.current.add(listener);
        return () => moveListenersRef.current.delete(listener);
      },
    }),
    [flushMoves, onNodesChange],
  );

  const handleNodesChangeRef = useRef(handleNodesChange);
  handleNodesChangeRef.current = handleNodesChange;

  const onFrameActivityRef = useRef(onFrameActivity);
  onFrameActivityRef.current = onFrameActivity;

  useMountEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const type = event.data?.type;
      if (type !== "component-size" && type !== "component-failed" && type !== "component-content-size") return;
      const { componentName, width, height } = event.data;

      const node = nodesRef.current.find(
        (n) => n.data.componentName === componentName,
      );
      // Only the frames' own origin may size them: on the web the canvas sits
      // on a page any other window can post to.
      if (!node || event.origin !== new URL(node.data.url).origin) return;
      // Its content's height, as it changes: an Auto height follows it.
      if (type === "component-content-size") {
        if (!Number.isFinite(height)) return;
        // The content's height went with the frame's own (min-h-screen under
        // a header, h-[50vh]): an Auto height would follow it with no end,
        // to the cap or down to nothing. The frame keeps the height it has,
        // and isn't Auto any more.
        if (event.data.followsViewport === true) {
          if (node.data.autoHeight) {
            setNodes((nodes) =>
              nodes.map((n) => (n.id === node.id ? { ...n, data: { ...n.data, autoHeight: false } } : n)),
            );
          }
          return;
        }
        contentHeightsRef.current.set(componentName, height);
        if (node.data.autoHeight && Math.round(clampReportedSize(height)) !== Math.round(frameHeight(node))) {
          handleNodesChangeRef.current([
            {
              id: node.id,
              type: "dimensions",
              dimensions: { width: frameWidth(node), height: clampReportedSize(height) },
              setAttributes: true,
            },
          ]);
        }
        return;
      }
      // Rendered, or never will be: its place in the loading queue is free.
      frameRendered.get(componentName)?.();
      if (type === "component-failed") return;
      // A size set in the size menu stays: only an Auto height takes the
      // component's.
      if (!node.data.sized || node.data.autoHeight) {
        handleNodesChangeRef.current([
          {
            id: node.id,
            type: "dimensions",
            dimensions: {
              width: node.data.sized ? frameWidth(node) : clampReportedSize(width),
              height: clampReportedSize(height),
            },
            setAttributes: true,
          },
        ]);
      }
      if (settlingRef.current.length > 0) {
        setNodes((nodes) => lineUp(nodes, settlingRef.current));
      }
      onFrameActivityRef.current?.();
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  });

  const savedLayoutsRef = useRef(savedLayouts);
  savedLayoutsRef.current = savedLayouts;

  const reactFlow = useReactFlow();

  // Sync nodes with the component list when it changes: a frame for each new
  // component, where it's saved to go (savedLayouts, as they are now) or else
  // lined up after the rest, and none for one that's gone (its file deleted).
  // React Flow's selection is a flag on the node and a frame's load slot is
  // freed as it unmounts, so only settlingRef has to forget it. (The host
  // drops its own selection in a deleted frame.)
  useEffect(() => {
    const layoutMap = new Map((savedLayoutsRef.current ?? []).map((l) => [l.componentName, l]));
    const shown = new Set(nodesRef.current.map((n) => n.data.componentName));
    const arriving = components.filter((c) => !shown.has(c.name));
    // The host has these where it put them.
    for (const c of arriving) {
      const layout = layoutMap.get(c.name);
      if (layout) toldRef.current!.set(frameNodeId(c.name), frameLayoutOf(placedFrame(c, layout, frameUrl)));
    }

    setNodes((currentNodes) => {
      const componentNames = new Set(components.map((c) => c.name));
      const existingComponentNames = new Set(
        currentNodes.map((n) => n.data.componentName)
      );
      const newComponents = components.filter(
        (c) => !existingComponentNames.has(c.name)
      );
      const keptNodes = currentNodes.filter((n) =>
        componentNames.has(n.data.componentName),
      );

      if (newComponents.length === 0 && keptNodes.length === currentNodes.length) {
        return currentNodes;
      }

      const placed = newComponents.filter((c) => layoutMap.has(c.name));
      const unplaced = newComponents.filter((c) => !layoutMap.has(c.name));

      // Recomputed from the nodes, not appended to, as StrictMode runs this
      // updater twice. A frame given its place is the user's doing (a paste),
      // like picking a frame: the rest stay put.
      const keptIds = new Set(keptNodes.map((n) => n.id));
      settlingRef.current = [
        ...new Set([
          ...(placed.length > 0 ? [] : settlingRef.current.filter((id) => keptIds.has(id))),
          ...unplaced.map((component) => frameNodeId(component.name)),
        ]),
      ];
      return lineUp(
        [
          ...keptNodes,
          ...placed.map((c) => placedFrame(c, layoutMap.get(c.name)!, frameUrl)),
          ...unplaced.map((c) => newFrame(c, frameUrl)),
        ],
        settlingRef.current,
      );
    });

    // The first frames of an empty canvas: brought into view, as the frames
    // the canvas opens with are.
    if (shown.size === 0 && arriving.length > 0) void reactFlow.fitView();
  }, [components, frameUrl, setNodes, reactFlow]);

  // After a box selection xyflow keeps a selection rect on top of the selected
  // nodes, and it swallows the double click that enters interaction mode. Around
  // a single node it looks just like a normal selection, so drop it.
  const store = useStoreApi();
  const soloBoxSelection = useStore(
    (s) => s.nodesSelectionActive && s.nodes.filter((n) => n.selected).length === 1,
  );

  useEffect(() => {
    if (soloBoxSelection) {
      store.setState({ nodesSelectionActive: false });
    }
  }, [soloBoxSelection, store]);

  // React Flow doesn't measure a hidden canvas. Shown again after the window or
  // a panel was resized, it has the size it had until its next look, which is
  // too late for a fitView made as it's shown (going to a frame on its page).
  useLayoutEffect(() => {
    const { domNode } = store.getState();
    if (hidden || !domNode?.offsetWidth || !domNode.offsetHeight) return;
    store.setState({ width: domNode.offsetWidth, height: domNode.offsetHeight });
  }, [hidden, store]);

  // The toolbars' layer (FrameToolbar), kept in step with the viewport.
  const domNode = useStore((s) => s.domNode);
  const toolbarHost = useMemo(() => domNode?.querySelector(".react-flow__renderer") ?? null, [domNode]);
  const [toolbarLayer, setToolbarLayer] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!toolbarLayer) return;
    let panned = "";
    let zoomed = NaN;
    const follow = () => {
      const [x, y, zoom] = store.getState().transform;
      const pan = `translate(${x}px, ${y}px)`;
      if (pan !== panned) {
        panned = pan;
        toolbarLayer.style.transform = pan;
      }
      if (zoom !== zoomed) {
        zoomed = zoom;
        for (const toolbar of toolbarLayer.children) {
          const { x, y, w } = (toolbar as HTMLElement).dataset;
          (toolbar as HTMLElement).style.transform = toolbarTransform(Number(x), Number(y), zoom);
          if (w !== undefined) sizeToolbar(toolbar as HTMLElement, Number(w), zoom);
        }
      }
    };
    follow();
    return store.subscribe(follow);
  }, [store, toolbarLayer]);

  const touch = useCoarsePointer();

  const focusMiniMapNode = useCallback(
    (_: React.MouseEvent, node: IframeReactFlowNode) => {
      reactFlow.fitView({ nodes: [{ id: node.id }], duration: 300, padding: 0.3 });
    },
    [reactFlow],
  );

  const frameActions = useMemo(
    () => ({
      onFullscreen,
      onFrameSize: sizeMenu ? resizeFrame : undefined,
      MenuCovers: typeof sizeMenu === "object" ? sizeMenu.Covers : undefined,
      onSeeCode,
      onRefresh,
      frameLayer,
      framesTakePointer,
      onFrameActivity,
      readOnly,
    }),
    [onFullscreen, sizeMenu, resizeFrame, onSeeCode, onRefresh, frameLayer, framesTakePointer, onFrameActivity, readOnly],
  );

  return (
    <CanvasControlsContext.Provider value={controls}>
    <FrameActionsContext.Provider value={frameActions}>
     <ToolbarLayerContext.Provider value={toolbarLayer}>
      {/* Its frames are hidden by content-visibility: with display, each is 0
          by 0 to React Flow, and its nodes set their own visibility. What
          visibility hides is the background, which is over the other canvas. */}
      <div
        className={cn("h-full w-full bg-(--ad-canvas) relative", className)}
        style={hidden ? { contentVisibility: "hidden", visibility: "hidden" } : undefined}
        inert={hidden}
      >
        <ReactFlow
          id={flowId}
          nodes={nodes}
          onNodesChange={handleNodesChange}
          nodeTypes={nodeTypes}
          fitView={!initialView}
          defaultViewport={initialView}
          maxZoom={8}
          minZoom={0.05}
          nodesDraggable={!readOnly}
          nodesConnectable={false}
          elementsSelectable={true}
          selectNodesOnDrag={true}
          selectionOnDrag={!touch}
          selectionMode={SelectionMode.Partial}
          panOnScroll={true}
          // React Flow's default (0.5) pans at half the trackpad's distance,
          // which feels heavy next to a scrolling page.
          panOnScrollSpeed={1.2}
          panOnDrag={touch ? true : [1, 2]}
          panActivationKeyCode={keysOff ? null : "Space"}
          // A frame is a file: React Flow's Backspace would only hide it, until
          // the canvas next opened. A host that deletes frames binds its own.
          deleteKeyCode={null}
          // undefined: React Flow's own default for each.
          selectionKeyCode={keysOff ? null : undefined}
          multiSelectionKeyCode={keysOff ? null : undefined}
          zoomActivationKeyCode={keysOff ? null : undefined}
          onlyRenderVisibleElements={false}
          proOptions={{ hideAttribution: true }}
        >
          {/* Phones have no room for it: they pinch and drag instead. */}
          {!touch && (
            <MiniMap
              position="bottom-right"
              pannable
              zoomable
              onNodeClick={focusMiniMapNode}
              // The titlebar's colour. No dimming outside the viewport, or the
              // whole map turns near-black: its outline marks it instead.
              bgColor="var(--ad-chrome)"
              nodeColor={miniMapNodeColor[theme]}
              nodeBorderRadius={6}
              maskColor="transparent"
              maskStrokeColor={MINIMAP[theme].view}
              maskStrokeWidth={1}
              style={miniMapStyle}
            />
          )}
          {children}
        </ReactFlow>
        {toolbarHost && createPortal(<div ref={setToolbarLayer} className="canvas-toolbar-layer" />, toolbarHost)}
      </div>
     </ToolbarLayerContext.Provider>
    </FrameActionsContext.Provider>
    </CanvasControlsContext.Provider>
  );
};
