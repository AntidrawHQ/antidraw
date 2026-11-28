import fs from "node:fs/promises";
import { getWorkspaceThumbnailPath } from "@/main/api/init";

// A workspace's thumbnail: its canvas as the main window last showed it
// (main.ts's "thumbnail:capture"), for the workspace viewer. One file a
// workspace, at a path its id gives; its mtime is its version.

export const saveThumbnail = async (workspaceId: string, jpeg: Buffer) => {
  const file = getWorkspaceThumbnailPath(workspaceId);
  // Renamed into place, so a read never sees half an image; a name of its
  // own, so two captures at once don't write the same file.
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmp, jpeg);
    await fs.rename(tmp, file);
  } catch (e) {
    await fs.rm(tmp, { force: true });
    throw e;
  }
};

// The canvas's width in CSS pixels, written into the JPEG as a comment
// (renderer/dashboard/crop.ts reads it): the capture is resized to one
// width whatever the canvas's, and the canvas's controls, which crop leaves
// out, are a fixed size in CSS pixels. Just after the SOI marker, where any
// decoder skips it.
export const CANVAS_WIDTH_COMMENT = "antidraw-canvas-width=";
export const withCanvasWidth = (jpeg: Buffer, width: number) => {
  const text = Buffer.from(`${CANVAS_WIDTH_COMMENT}${Math.round(width)}`, "ascii");
  const segment = Buffer.alloc(4 + text.length);
  segment.writeUInt16BE(0xfffe, 0);
  segment.writeUInt16BE(2 + text.length, 2);
  text.copy(segment, 4);
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)]);
};

// The image, or null before the first capture.
export const readThumbnail = async (workspaceId: string) =>
  fs.readFile(getWorkspaceThumbnailPath(workspaceId)).catch(() => null);

// For the viewer's ?v=: a new one each capture. Null before the first.
export const getThumbnailVersion = async (workspaceId: string) => {
  try {
    const { mtimeMs } = await fs.stat(getWorkspaceThumbnailPath(workspaceId));
    return Math.round(mtimeMs);
  } catch {
    return null;
  }
};
