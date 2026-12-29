import { z } from "zod";
import { sitePages, type SitePage } from "@/renderer/canvas/canvas-file";

// The parts of canvas.json the app reads, to show a published site and to fork
// it. The file is the site's, so it's checked. Not in canvas-file.ts: the
// share page takes that, and has no zod.
const frames = z.object({
  components: z.array(z.object({ name: z.string() })),
  layouts: z.array(
    z.object({
      componentName: z.string(),
      x: z.number(),
      y: z.number(),
      width: z.number(),
      height: z.number(),
      // Its size was set by hand: what its component reports doesn't change it.
      sized: z.boolean().optional(),
      autoHeight: z.boolean().optional(),
    }),
  ),
});
const canvasFile = z.union([
  z.object({ pages: z.array(frames.extend({ id: z.string(), name: z.string() })).min(1) }),
  // From before there were pages.
  frames,
]);

/** The pages in a site's canvas.json; throws when it isn't one. */
export const readCanvasFile = (json: unknown): SitePage[] => sitePages(canvasFile.parse(json));
