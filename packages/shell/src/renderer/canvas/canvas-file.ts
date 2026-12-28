import type { FrameLayout } from "./Canvas";

// canvas.json, published next to a workspace's built components: what the
// shell's canvas would show, frozen at publish time. The share page
// (@antidraw/share-page) reads it from the site and draws the canvas.
export type CanvasFile = {
  version: 2;
  name: string;
  /** In order, empty ones too. A component is on one of them. */
  pages: SitePage[];
};

export type SitePage = {
  id: string;
  name: string;
  components: { name: string }[];
  layouts: FrameLayout[];
};

// As it was before there were pages, which sites published then still have.
export type CanvasFileV1 = Omit<CanvasFile, "version" | "pages"> & Omit<SitePage, "id" | "name"> & { version: 1 };

/** A site's pages: one from before there were any is all on one. */
export const sitePages = (
  file: Pick<CanvasFile, "pages"> | Pick<CanvasFileV1, "components" | "layouts">,
): SitePage[] =>
  "pages" in file ? file.pages : [{ id: "page-1", name: "Page 1", components: file.components, layouts: file.layouts }];

// A frame as canvas.json has it: its place and size, and whether the size was
// set in its size menu (sized) and its height is Auto, only when they are, so
// canvas.json is as it was for frames nobody sized. Without them, the share
// page's canvas would size every frame from what its component reports.
export const canvasLayout = ({ componentName, x, y, width, height, sized, autoHeight }: FrameLayout): FrameLayout => ({
  componentName,
  x,
  y,
  width,
  height,
  ...(sized && { sized: true }),
  ...(autoHeight && { autoHeight: true }),
});
