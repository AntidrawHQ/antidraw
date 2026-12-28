import type { ReactNode } from "react";
import { Canvas } from "./Canvas";
import type { SitePage } from "./canvas-file";
import { PageCanvases } from "./PageCanvases";

// A published site's pages, each its own canvas, for whoever shows one: the
// share page, and the app's view of it. The page that's open is the host's.

export const SiteCanvases = ({
  pages,
  open,
  frameUrl,
  onFullscreen,
  readOnly,
  keysOff = false,
  children,
}: {
  pages: SitePage[];
  open: string;
  frameUrl: (componentName: string) => string;
  onFullscreen: (url: string) => void;
  readOnly?: boolean;
  keysOff?: boolean;
  // Rendered inside the open page's React Flow.
  children?: ReactNode;
}) => (
  <div className="relative isolate h-full">
    <PageCanvases pages={pages} open={open}>
      {(id, view) => {
        const page = pages.find((p) => p.id === id)!;
        return (
          <>
            <Canvas
              components={page.components}
              savedLayouts={page.layouts}
              frameUrl={frameUrl}
              onFullscreen={onFullscreen}
              readOnly={readOnly}
              keysOff={keysOff || !view.open}
              hidden={!view.open}
              initialView={view.initialView}
              className="absolute inset-0"
            >
              {view.open && children}
            </Canvas>
            {/* Over its canvas, which is there for frames a later publish puts on it. */}
            {view.open && page.components.length === 0 && (
              <div className="absolute inset-0 grid place-items-center bg-(--ad-canvas) text-[13px] text-(--ad-text-muted)">
                Nothing on this page yet
              </div>
            )}
          </>
        );
      }}
    </PageCanvases>
  </div>
);
