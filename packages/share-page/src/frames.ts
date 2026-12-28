// A snapshot's components as a list, for screens that can't show the canvas
// (app/touch): which comes after which, and how big each is. And what the URL
// has open: a page, or in the list a component.

// The parts of a page in canvas.json this reads (the shell's SitePage has them).
// Spelled out here so the tests, which run without the shell's sources, can
// load this file.
type Layout = { componentName: string; x: number; y: number; width: number; height: number };
type Page = { components: { name: string }[]; layouts: Layout[] };

export type Frame = {
  name: string;
  width: number;
  height: number;
  /** False when canvas.json has no size of its own for it. */
  sized: boolean;
};

// What the canvas gives a frame nobody has sized (Canvas.tsx's
// NEW_FRAME_SIZE). A layout that still has it says nothing about the
// component.
const UNSIZED = { width: 400, height: 300 };

/**
 * The components in the order the canvas reads: rows from the top, each from
 * its left. A frame is in a row when it starts above the middle of the row's
 * first frame, so frames set side by side at slightly different heights stay
 * together. Components the canvas hasn't placed come last, as canvas.json
 * lists them.
 */
export const framesInReadingOrder = (page: Page): Frame[] => {
  const known = new Set(page.components.map((component) => component.name));
  const placed = new Map(
    page.layouts.filter((layout) => known.has(layout.componentName)).map((layout) => [layout.componentName, layout]),
  );

  const rows: { top: number; height: number; layouts: Layout[] }[] = [];
  for (const layout of [...placed.values()].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && layout.y < row.top + row.height / 2) row.layouts.push(layout);
    else rows.push({ top: layout.y, height: layout.height, layouts: [layout] });
  }

  const ordered = rows.flatMap((row) =>
    row.layouts
      .sort((a, b) => a.x - b.x)
      .map(({ componentName, width, height }): Frame => {
        const sized = width > 0 && height > 0 && !(width === UNSIZED.width && height === UNSIZED.height);
        return sized
          ? { name: componentName, width, height, sized }
          : { name: componentName, ...UNSIZED, sized: false };
      }),
  );
  const unplaced = page.components
    .filter((component) => !placed.has(component.name))
    .map((component): Frame => ({ name: component.name, ...UNSIZED, sized: false }));
  return [...ordered, ...unplaced];
};

// As far out as a browser zooms a page.
const MIN_PAGE_SCALE = 0.1;

/**
 * The viewport a page takes to show a frame wider than the screen whole: as
 * wide as the frame, at the scale that fits it to the screen. Null for a
 * frame the screen already has room for. A frame too wide for any scale a
 * browser allows gets the widest page there is, and scrolls sideways in it.
 */
export const pageViewport = (frameWidth: number, screenWidth: number): { width: number; scale: number } | null => {
  if (!(screenWidth > 0) || !(frameWidth > screenWidth)) return null;
  const scale = Math.max(screenWidth / frameWidth, MIN_PAGE_SCALE);
  return { width: Math.round(screenWidth / scale), scale };
};

// The open component is in the URL (?c=<name>), so the browser's back returns
// to the list and a link can point at one component. The canvas, which shows
// them all, opens on its page.
const COMPONENT = "c";
// The open page is too (?p=<id>), once one is picked. By its id, so a link to
// it outlasts its name and its place among the others.
const PAGE = "p";

/** The component a URL's query names, or null when it names none. */
export const openName = (search: string): string | null => new URLSearchParams(search).get(COMPONENT);

/**
 * The page a URL's query names, or that has the component it names. Null for
 * neither, or for ones the snapshot doesn't have: the first is open then.
 */
export const pageInUrl = (search: string, pages: (Pick<Page, "components"> & { id: string })[]): string | null => {
  const id = new URLSearchParams(search).get(PAGE);
  const name = openName(search);
  const page =
    pages.find((page) => page.id === id) ??
    pages.find((page) => page.components.some((component) => component.name === name));
  return page?.id ?? null;
};

/** Which frame a URL's query has open, or null for the list. */
export const openFrame = (search: string, frames: Frame[]): number | null => {
  const name = openName(search);
  if (name === null) return null;
  const index = frames.findIndex((frame) => frame.name === name);
  return index === -1 ? null : index;
};

const withParam = (search: string, key: string, value: string | null) => {
  const params = new URLSearchParams(search);
  if (value === null) params.delete(key);
  else params.set(key, value);
  const query = params.toString();
  return query ? `?${query}` : "";
};

/** The query with a frame open, or with none (null); other parameters are kept. */
export const searchWith = (search: string, name: string | null) => withParam(search, COMPONENT, name);

/** The query with a page open; other parameters are kept. */
export const searchWithPage = (search: string, id: string) => withParam(search, PAGE, id);
