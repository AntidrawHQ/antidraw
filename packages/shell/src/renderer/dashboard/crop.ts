// Where the frames are in a canvas capture, so a thumbnail can show them at a
// size that reads instead of the whole canvas with the frames small in the
// middle of it.
//
// A capture is the canvas as the window had it: canvas grey, the frames, and
// the canvas's own controls in three of its corners (the tools top left, the
// panel toggle top right, the minimap bottom right). The frames are found by
// what isn't the grey, outside those controls.
//
// It reads the JPEG's pixels, and the canvas's width main writes into it: the
// controls are a fixed size in CSS pixels, and a capture is one width whatever
// the canvas's.

/** A rectangle in the capture, in fractions of its width and height. It can run past the capture's edges. */
export type Box = { x: number; y: number; width: number; height: number };

// The capture is read at this width: enough to find the frames, and it averages the JPEG's noise away.
const READ_WIDTH = 160;
// How far from the canvas's grey, per channel, counts as something on it. On
// Antidraw Light's canvas (#FAFAFA) a white frame is only 5 away; on the dark
// one (#282828) a #222222 frame is 6.
const THRESHOLD = 5;
const LIGHT_THRESHOLD = 3;
// The canvas's grey in each theme (theme.css --ad-canvas).
const CANVASES = [40, 250];
// Room left around the frames, as a share of their larger side.
const MARGIN = 0.07;
// The most it zooms in, for the list's 96px tile: a third of the capture's width is one capture pixel to one of the
// tile's on a 2x screen. A wider tile is given more of the capture (leastWidth below), to stay as sharp.
const LEAST_WIDTH = 0.3;
// A capture's width, as main saves it.
const CAPTURE_WIDTH = 640;

/** The least of a capture's width a tile `tileWidth` CSS pixels wide shows, so it isn't drawn larger than it is. */
export const leastWidth = (tileWidth: number) => Math.min(1, Math.max(LEAST_WIDTH, (tileWidth * 2) / CAPTURE_WIDTH));

/**
 * A capture as read: its width over its height, its frames' bounds (null: nothing on its canvas), and its canvas's
 * grey, which is the theme's it was taken in.
 */
export type Capture = { ratio: number; frames: Box | null; grey?: string };

const captures = new Map<string, Promise<Capture>>();

/**
 * Reads a capture, once: `key` names it (a workspace and its capture's version), whichever of its copies it's read
 * from. From the JPEG itself where there is one, not from a URL made for it: that one goes when its tile does.
 */
export const readCapture = (source: Blob | string, key: string): Promise<Capture> => {
  let capture = captures.get(key);
  if (!capture) {
    capture = read(source);
    captures.set(key, capture);
    // One that couldn't be read is tried again the next time it's shown.
    capture.catch(() => captures.delete(key));
  }
  return capture;
};

const picture = async (source: Blob | string) => {
  if (typeof source !== "string") return createImageBitmap(source);
  const image = new Image();
  image.src = source;
  await image.decode();
  return image;
};

// The canvas's width in CSS pixels, from the comment main writes into the JPEG (main's thumbnail.service.ts).
// A capture from before that has none: those were taken of canvases about as wide as a capture.
const CANVAS_WIDTH_COMMENT = "antidraw-canvas-width=";
export const canvasWidthOf = async (source: Blob | string) => {
  if (typeof source === "string") return CAPTURE_WIDTH;
  const bytes = new Uint8Array(await source.slice(0, 1024).arrayBuffer());
  // The segments after SOI, up to the image data.
  for (let at = 2; at + 4 <= bytes.length && bytes[at] === 0xff; ) {
    const marker = bytes[at + 1]!;
    if (marker === 0xda) break;
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    if (marker === 0xfe) {
      const text = String.fromCharCode(...bytes.subarray(at + 4, Math.min(bytes.length, at + 2 + length)));
      const width = text.startsWith(CANVAS_WIDTH_COMMENT) ? Number(text.slice(CANVAS_WIDTH_COMMENT.length)) : NaN;
      if (width > 0) return width;
    }
    at += 2 + length;
  }
  return CAPTURE_WIDTH;
};

// The canvas's controls, in CSS pixels from the canvas's corners, with their shadows (a 16px blur, 4px down):
// the tools top left (React Flow's 15px panel margin, three 32px tools), the panel toggle top right
// (right-4 top-4 size-8), the minimap bottom right (180×120, at the panel margin).
const SHADOW = 20;
// And in the pixels read, one of the JPEG's 16px colour blocks: a control's blue spreads that far past it.
const BLEED = (16 * READ_WIDTH) / CAPTURE_WIDTH;
const TOOLS = { right: 15 + 40 + SHADOW, bottom: 15 + 108 + SHADOW };
const TOGGLE = { left: 16 + 32 + SHADOW, bottom: 16 + 32 + SHADOW };
const MINIMAP = { left: 15 + 180 + SHADOW, top: 15 + 120 + SHADOW };

/**
 * The canvas's grey in a capture's pixels, `w` wide: the theme's canvas there's most of along the capture's edge. Not
 * in all of it: a frame can cover more than the canvas does, and be the other theme's grey. With neither at the edge,
 * the colour there's most of.
 */
export const greyOf = (data: Uint8ClampedArray, w: number): [number, number, number] => {
  const h = data.length / 4 / w;
  const near = CANVASES.map(() => 0);
  const counts = new Map<number, number>();
  let grey = 0;
  let most = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1)
        CANVASES.forEach((canvas, c) => {
          if (Math.max(Math.abs(r - canvas), Math.abs(g - canvas), Math.abs(b - canvas)) <= 1) near[c]!++;
        });
      const key = (r << 16) | (g << 8) | b;
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      if (n > most) [grey, most] = [key, n];
    }
  }
  const [dark, light] = near as [number, number];
  // A few pixels of it are a frame's own. A gap between two frames meets the edge in only two short runs.
  if (Math.max(dark, light) > (2 * (w + h)) / 100) {
    const canvas = CANVASES[dark >= light ? 0 : 1]!;
    return [canvas, canvas, canvas];
  }
  return [grey >> 16, (grey >> 8) & 255, grey & 255];
};

/**
 * The frames' bounds in a capture's pixels, `w` by `h` as read, of a canvas `canvasWidth` CSS pixels wide: what
 * isn't the canvas's grey, outside its controls. Null: nothing on its canvas.
 */
export const framesIn = (data: Uint8ClampedArray, w: number, h: number, canvasWidth: number): Box | null => {
  const [r, g, b] = greyOf(data, w);
  const threshold = Math.min(r, g, b) > 240 ? LIGHT_THRESHOLD : THRESHOLD;

  // A CSS pixel, in the pixels read.
  const css = w / canvasWidth;
  const control = (x: number, y: number) =>
    (x < TOOLS.right * css + BLEED && y < TOOLS.bottom * css + BLEED) ||
    (x > w - TOGGLE.left * css - BLEED && y < TOGGLE.bottom * css + BLEED) ||
    (x > w - MINIMAP.left * css - BLEED && y > h - MINIMAP.top * css - BLEED);

  let [left, top, right, bottom] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (Math.max(Math.abs(data[i]! - r), Math.abs(data[i + 1]! - g), Math.abs(data[i + 2]! - b)) <= threshold) continue;
      if (control(x, y)) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < left) return null;
  return { x: left / w, y: top / h, width: (right - left + 1) / w, height: (bottom - top + 1) / h };
};

const read = async (source: Blob | string): Promise<Capture> => {
  const [image, canvasWidth] = await Promise.all([picture(source), canvasWidthOf(source)]);
  const [width, height] = "naturalWidth" in image ? [image.naturalWidth, image.naturalHeight] : [image.width, image.height];
  const ratio = width / height;
  const w = READ_WIDTH;
  const h = Math.max(1, Math.round(w / ratio));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return { ratio, frames: null };
  context.drawImage(image, 0, 0, w, h);
  if ("close" in image) image.close();
  const { data } = context.getImageData(0, 0, w, h);
  return { ratio, frames: framesIn(data, w, h, canvasWidth), grey: `rgb(${greyOf(data, w).join(" ")})` };
};

/**
 * The part of the capture a tile of `aspect` (its width over its height) shows: the frames with a margin, grown to
 * the tile's shape about their centre. `ratio` is the capture's own width over height.
 */
export const fit = (frames: Box, ratio: number, aspect: number, least = LEAST_WIDTH): Box => {
  // In units of the capture's width, so a square is a square.
  const fw = frames.width;
  const fh = frames.height / ratio;
  const margin = Math.max(fw, fh) * MARGIN;
  let width = Math.max(fw + 2 * margin, (fh + 2 * margin) * aspect, least);
  let height = width / aspect;
  const cx = frames.x + frames.width / 2;
  const cy = (frames.y + frames.height / 2) / ratio;
  // Back to fractions of each side.
  [width, height] = [width, height * ratio];
  return { x: cx - width / 2, y: cy * ratio - height / 2, width, height };
};
