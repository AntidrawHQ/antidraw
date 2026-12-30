import type { IpcMainEvent, WebContents } from "electron";
import { placeFramesSchema } from "@/main/api/controllers/workspace.controller";
import { placeFrames } from "@/main/api/services/frame-layout.service";

// The main window's frames' places not saved yet, as it closes or reloads
// (renderer/lib/frame-layout-ops.ts). It waits for the answer, so there
// always is one, and soon.
export const placeFramesAtClose = async (
  event: Pick<IpcMainEvent, "sender" | "returnValue">,
  mainWindow: WebContents | undefined,
  workspaceId: unknown,
  layouts: unknown,
) => {
  try {
    const places = placeFramesSchema.safeParse({ layouts });
    if (event.sender !== mainWindow || typeof workspaceId !== "string" || !places.success) return;
    await Promise.race([
      placeFrames(workspaceId, places.data.layouts),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
  } finally {
    event.returnValue = null;
  }
};
