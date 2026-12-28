import { frameLayouts, type NewFrameLayout } from "@/main/api/models/frame-layout.model";
import { workspaces } from "@/main/api/models/workspace.model";
import { db } from "@/main/db";
import { eq, sql } from "drizzle-orm";
import { ok, err } from "neverthrow";

export const getFrameLayouts = async (workspaceId: string) => {
  try {
    const result = await db
      .select()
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

type FramePlace = Omit<NewFrameLayout, "workspaceId">;

// Puts these frames where they're given, and leaves the others where they
// are. A frame that's gone keeps its place: written again (as an agent does
// to a file), it's back there.
export const placeFrames = async (workspaceId: string, places: FramePlace[]) => {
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
