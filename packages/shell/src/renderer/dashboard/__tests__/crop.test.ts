import { expect, it } from "vitest";
import { withCanvasWidth } from "@/main/services/thumbnail.service";
import { canvasWidthOf, fit, framesIn, greyOf, type Box } from "../crop";

// The part of a capture a thumbnail shows, for a 96×60 tile (the list's).
const TILE = 96 / 60;
const shown = (frames: Box, ratio: number) => {
  const part = fit(frames, ratio, TILE);
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    x: round(part.x),
    y: round(part.y),
    width: round(part.width),
    height: round(part.height),
    // The tile's shape, in the capture's own pixels.
    aspect: round((part.width * ratio) / part.height),
    // The frames' middle is the tile's.
    centred:
      round(part.x + part.width / 2) === round(frames.x + frames.width / 2) &&
      round(part.y + part.height / 2) === round(frames.y + frames.height / 2),
  };
};

it("shows the frames with a margin, in the tile's shape, about their middle", () => {
  expect({
    // Frames across the middle half of a square capture.
    "frames in the middle": shown({ x: 0.25, y: 0.3, width: 0.5, height: 0.25 }, 1),
    // Tall frames: the tile is as tall as they are, and wider than the capture.
    "taller than the tile": shown({ x: 0.4, y: 0.1, width: 0.2, height: 0.8 }, 1),
    // A capture taller than wide, as the canvas is beside the chat.
    "a tall capture": shown({ x: 0.2, y: 0.4, width: 0.6, height: 0.2 }, 640 / 854),
    // One small frame: no closer than a third of the capture's width.
    "a small frame": shown({ x: 0.48, y: 0.48, width: 0.04, height: 0.04 }, 1),
  }).toMatchInlineSnapshot(`
    {
      "a small frame": {
        "aspect": 1.6,
        "centred": true,
        "height": 0.187,
        "width": 0.3,
        "x": 0.35,
        "y": 0.406,
      },
      "a tall capture": {
        "aspect": 1.6,
        "centred": true,
        "height": 0.32,
        "width": 0.684,
        "x": 0.158,
        "y": 0.34,
      },
      "frames in the middle": {
        "aspect": 1.6,
        "centred": true,
        "height": 0.356,
        "width": 0.57,
        "x": 0.215,
        "y": 0.247,
      },
      "taller than the tile": {
        "aspect": 1.6,
        "centred": true,
        "height": 0.912,
        "width": 1.459,
        "x": -0.23,
        "y": 0.044,
      },
    }
  `);
});

// A capture as read, 160 pixels wide, of a canvas `width` × `height` CSS pixels: its grey, and white where `rects`
// (in CSS pixels) are.
const READ = 160;
type Rect = [x: number, y: number, width: number, height: number];
const capture = (width: number, height: number, rects: Rect[], grey = 40) => {
  const css = READ / width;
  const h = Math.round(height * css);
  const data = new Uint8ClampedArray(READ * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < READ; x++) {
      const on = rects.some(([rx, ry, rw, rh]) => x >= rx * css && x < (rx + rw) * css && y >= ry * css && y < (ry + rh) * css);
      data.set(on ? [255, 255, 255, 255] : [grey, grey, grey, 255], (y * READ + x) * 4);
    }
  return { data, h, css };
};
// The canvas's controls on a canvas `width` × `height`: the tools, the panel toggle and the minimap.
const controls = (width: number, height: number): Rect[] => [
  [15, 15, 40, 108],
  [width - 48, 16, 32, 32],
  [width - 195, height - 135, 180, 120],
];
// The frames found, in the canvas's CSS pixels.
const found = (width: number, height: number, frames: Rect[], grey?: number) => {
  const { data, h, css } = capture(width, height, [...controls(width, height), ...frames], grey);
  const box = framesIn(data, READ, h, width);
  return box && [box.x, box.y, box.width, box.height].map((n, i) => Math.round((n * (i % 2 ? h : READ)) / css));
};

it("finds the frames and not the canvas's controls, however wide the canvas", () => {
  expect({
    // The default window's: 900 wide, less the icon strip and the chat.
    narrow: found(350, 600, [[120, 250, 110, 100]]),
    // A canvas as wide as a capture.
    "as wide as a capture": found(640, 500, [[200, 150, 240, 200]]),
    // A wide one: a frame towards the minimap's corner, but clear of it.
    wide: found(1800, 1000, [[1300, 700, 250, 250]]),
    // Nothing but the controls.
    empty: found(350, 600, []),
  }).toMatchInlineSnapshot(`
    {
      "as wide as a capture": [
        200,
        152,
        240,
        200,
      ],
      "empty": null,
      "narrow": [
        120,
        252,
        112,
        98,
      ],
      "wide": [
        1305,
        709,
        248,
        248,
      ],
    }
  `);
});

// Antidraw Light's canvas is #FAFAFA, which white is only 5 off.
it("finds a white frame on the light canvas, as on the dark one", () => {
  const frame: Rect[] = [[200, 150, 240, 200]];
  expect(found(640, 500, frame, 250)).toEqual(found(640, 500, frame, 40));
});

it("finds a white frame that covers most of the canvas, in both themes", () => {
  const frame: Rect[] = [[40, 60, 560, 400]];
  const [dark, light] = [40, 250].map((grey) => found(640, 500, frame, grey));
  expect({ dark, light }).toMatchInlineSnapshot(`
    {
      "dark": [
        40,
        60,
        560,
        400,
      ],
      "light": [
        40,
        60,
        560,
        400,
      ],
    }
  `);
});

it("reads the canvas's grey, for the tile around a capture from the other theme", () => {
  const greys = [40, 250].map((grey) => greyOf(capture(640, 500, [[200, 150, 240, 200]], grey).data));
  expect(greys).toEqual([
    [40, 40, 40],
    [250, 250, 250],
  ]);
});

it("reads the canvas's width from the comment main writes into the capture, and takes a capture's width without one", async () => {
  // SOI, then an APP0 segment and the image data's start, as a JPEG has them.
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xda, 0x00, 0x02]);
  expect({
    written: await canvasWidthOf(new Blob([withCanvasWidth(jpeg, 351.6)])),
    none: await canvasWidthOf(new Blob([jpeg])),
  }).toEqual({ written: 352, none: 640 });
});
