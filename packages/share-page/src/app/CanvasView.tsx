import { useMemo } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { Canvas } from "@/renderer/canvas/Canvas";
import type { CanvasFile } from "@/renderer/canvas/canvas-file";
import { OpenInAntidraw } from "./OpenInAntidraw";
import { Shot } from "./Shot";

// The shell's canvas, read-only: each frame loads the site's Preview page.
// Frames can still be moved and resized, but nothing is saved. To change it
// for good there's Open in Antidraw, over its top right. On its own module so
// that touch screens, which get the list instead (./touch), never download
// it.
//
// With `shot`, it is the canvas alone for its preview image (../shot.ts): no
// name or button over it, and <Shot> puts the view on what the picture shows and says when
// that has rendered. The canvas's own minimap and frame toolbars are hidden in app.css.

const openFullscreen = (url: string) => {
  window.open(url, "_blank", "noopener");
};

export default function CanvasView({
  slug,
  file,
  frameUrl,
  shot = false,
}: {
  slug: string;
  file: CanvasFile;
  frameUrl: (name: string) => string;
  shot?: boolean;
}) {
  // Where the frames' pages are: only they may say a frame has rendered.
  const origin = useMemo(() => new URL(frameUrl("")).origin, [frameUrl]);
  return (
    <ReactFlowProvider>
      <div className="relative h-full">
        {!shot && (
          <>
            <div className="pointer-events-none absolute left-4 top-3 z-10 text-xs font-medium text-neutral-400">
              {file.name}
            </div>
            <OpenInAntidraw slug={slug} />
          </>
        )}
        <Canvas
          components={file.components}
          savedLayouts={file.layouts}
          frameUrl={frameUrl}
          onFullscreen={openFullscreen}
        >
          {shot && <Shot origin={origin} />}
        </Canvas>
      </div>
    </ReactFlowProvider>
  );
}
