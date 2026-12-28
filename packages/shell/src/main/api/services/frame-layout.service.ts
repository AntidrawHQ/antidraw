import { frameLayouts, type NewFrameLayout } from "@/main/api/models/frame-layout.model";
import { workspaces } from "@/main/api/models/workspace.model";
import { db } from "@/main/db";
import { eq, sql } from "drizzle-orm";
import { ok, err } from "neverthrow";

// Where frames are, in the database. The rest of the app reads and saves it
// through frames.service, in turn with the frames' files.

export type FramePlace = Omit<NewFrameLayout, "workspaceId">;

export const getFrameLayouts = async (workspaceId: string) => {
  try {
    const result = await db
      .select({
        componentName: frameLayouts.componentName,
        x: frameLayouts.x,
        y: frameLayouts.y,
        width: frameLayouts.width,
        height: frameLayouts.height,
        sized: frameLayouts.sized,
        autoHeight: frameLayouts.autoHeight,
      })
      .from(frameLayouts)
      .where(eq(frameLayouts.workspaceId, workspaceId));

    return ok(result);
  } catch (_e) {
    return err({
      status: 500 as const,
      code: "DB_ERROR",
      message: "Failed to get frame layouts",
    });
  }
};

// All of them or none.
export const saveFrameLayouts = async (workspaceId: string, places: FramePlace[]) => {
  try {
    const [workspace] = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId));
    if (!workspace) {
      return err({ status: 404 as const, code: "NOT_FOUND", message: "Workspace not found" });
    }

    if (places.length > 0) {
      await db
        .insert(frameLayouts)
        .values(places.map((p) => ({ ...p, workspaceId })))
        .onConflictDoUpdate({
          target: [frameLayouts.workspaceId, frameLayouts.componentName],
          set: {
            x: sql`excluded.x`,
            y: sql`excluded.y`,
            width: sql`excluded.width`,
            height: sql`excluded.height`,
            sized: sql`excluded.sized`,
            autoHeight: sql`excluded.auto_height`,
          },
        });
    }

    return ok(true);
  } catch (_e) {
    return err({
      status: 500 as const,
      code: "DB_ERROR",
      message: "Failed to place frames",
    });
  }
};
