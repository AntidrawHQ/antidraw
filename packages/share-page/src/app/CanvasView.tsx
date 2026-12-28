import { useMemo } from "react";
import { PageSwitcher } from "@/renderer/canvas/PageSwitcher";
import { SiteCanvases } from "@/renderer/canvas/SiteCanvases";
import type { SitePage } from "@/renderer/canvas/canvas-file";
import { openPageOf } from "@/shared/utils/pages";
import { pageInUrl } from "../frames";
import { Shot } from "./Shot";
import { openPage, useUrlSearch } from "./url-page";

// The shell's canvas, read-only, one for each page: each frame loads the
// site's Preview page. Frames can still be moved and resized, but nothing is
// saved. On its own module so that touch screens, which get the list instead
// (./touch), never download it.
//
// With `shot`, it is the canvas alone for its preview image (../shot.ts): no
// name over it, and <Shot> puts the view on what the picture shows and says when
// that has rendered. The canvas's own minimap and frame toolbars are hidden in app.css.

const openFullscreen = (url: string) => {
  window.open(url, "_blank", "noopener");
};

export default function CanvasView({
  name,
  pages,
  frameUrl,
  shot = false,
}: {
  name: string;
  pages: SitePage[];
  frameUrl: (name: string) => string;
  shot?: boolean;
}) {
  // Where the frames' pages are: only they may say a frame has rendered.
  const origin = useMemo(() => new URL(frameUrl("")).origin, [frameUrl]);
  const search = useUrlSearch();
  // The picture is of the first page there's something to see on.
  const pictured = shot ? pages.find((page) => page.components.length > 0)?.id : undefined;
  const open = openPageOf(pages, pictured ?? pageInUrl(search, pages)).id;
  return (
    <div className="relative h-full">
      <SiteCanvases pages={pages} open={open} frameUrl={frameUrl} onFullscreen={openFullscreen}>
        {shot && <Shot origin={origin} />}
      </SiteCanvases>
      {!shot && (
        <div className="pointer-events-none absolute top-2.5 left-4 z-10 flex h-[26px] items-center gap-2.5 text-xs font-medium text-neutral-400">
          <span className="max-w-[280px] truncate">{name}</span>
          <div className="pointer-events-auto">
            <PageSwitcher pages={pages} open={open} onOpen={openPage} />
          </div>
        </div>
      )}
    </div>
  );
}
