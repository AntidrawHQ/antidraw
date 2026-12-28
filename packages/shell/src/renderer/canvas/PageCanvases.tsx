import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { ReactFlowProvider, useStoreApi, type Viewport } from "@xyflow/react";

// The canvases of a workspace's pages, or a published site's: the open one,
// and those open lately, hidden under it with their frames as they were left.

// How long a page's frames stay loaded once another page is open.
const UNLOAD_AFTER_MS = 15 * 60_000;

// What a page's canvas is rendered with.
type PageView = {
  open: boolean;
  // Where its view was, if it was up before and unloaded since.
  initialView: Viewport | undefined;
};

const KeptPage = ({
  page,
  open,
  views,
  onUnload,
  children,
}: {
  page: string;
  open: boolean;
  // Where the view was on each page unloaded since the workspace opened.
  views: Map<string, Viewport>;
  onUnload: (page: string) => void;
  children: (page: string, view: PageView) => ReactNode;
}) => {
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

  return children(page, { open, initialView });
};

export const PageCanvases = ({
  pages,
  open,
  children,
}: {
  pages: { id: string }[];
  open: string;
  // A page's canvas, in a React Flow provider of its own.
  children: (page: string, view: PageView) => ReactNode;
}) => {
  // The pages loaded: the open one, and those hidden since, until each has
  // been for long enough. In the order they were opened, not the pages' own:
  // a canvas that moves in the document has its frames load again.
  const [loaded, setLoaded] = useState([open]);
  if (!loaded.includes(open)) setLoaded([...loaded, open]);
  const unload = useCallback((page: string) => setLoaded((loaded) => loaded.filter((p) => p !== page)), []);
  const [views] = useState(() => new Map<string, Viewport>());

  return loaded
    .filter((page) => pages.some((p) => p.id === page))
    .map((page) => (
      <ReactFlowProvider key={page}>
        <KeptPage page={page} open={page === open} views={views} onUnload={unload}>
          {children}
        </KeptPage>
      </ReactFlowProvider>
    ));
};
