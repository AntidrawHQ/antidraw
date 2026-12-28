import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { isComponentName } from "@/shared/utils/component-name";
import {
  createWorkspace,
  listWorkspaces,
  getWorkspace,
  deleteWorkspace,
  type CreateWorkspaceEvent,
} from "../services/workspace.service";
import {
  startDevServer,
  stopDevServer,
  getDevServerStatus,
} from "@/main/services/dev-server.service";
import { forkPublishedSite, type ForkWorkspaceEvent } from "@/main/services/fork.service";
import { isPublishing, publishWorkspace, type PublishEvent } from "@/main/services/publish.service";
import { readThumbnail } from "@/main/services/thumbnail.service";
import { track } from "@/main/lib/posthog";
import { listConversations } from "../services/chat.service";
import { listComponents, getComponentSource } from "../services/component.service";
import { createFrames, deleteFrames, listFrames, placeFrames } from "../services/frames.service";
import { createPage, deletePage, listPages, moveFramesToPage, movePage, renamePage } from "../services/pages.service";

export const workspaceController = new Hono();

const createWorkspaceSchema = z.object({
  name: z.string().min(1),
});

const workspaceIdParamSchema = z.object({
  workspaceId: z.uuid(),
});

const componentNameParamSchema = z.object({
  workspaceId: z.uuid(),
  componentName: z.string().refine(isComponentName, "invalid component name"),
});

export type { CreateWorkspaceEvent as CreateWorkspaceResponse };
export type { ForkWorkspaceEvent as ForkSiteResponse };

/** A publish as it goes, then how it ended. */
export type PublishStreamEvent =
  | PublishEvent
  | { type: "done"; url: string }
  | { type: "error"; code: string; message: string };

workspaceController.post(
  "/",
  zValidator("json", createWorkspaceSchema),
  async (ctx) => {
    const { name } = ctx.req.valid("json");

    const existing = await listWorkspaces();
    const isFirst = existing.isOk() && existing.value.length === 0;
    const startedAt = Date.now();
    let step: string | null = null;
    track("workspace_create_started", { is_first_workspace: isFirst });

    return streamSSE(ctx, async (stream) => {
      for await (const event of createWorkspace(name)) {
        if (event.type === "status") step = event.status;
        if (event.type === "done")
          track("workspace_create_completed", {
            workspace_id: event.workspace.id,
            is_first_workspace: isFirst,
            duration_ms: Date.now() - startedAt,
          });
        if (event.type === "error")
          track("workspace_create_failed", {
            is_first_workspace: isFirst,
            failed_step: step,
            error_code: event.error.code,
            duration_ms: Date.now() - startedAt,
          });
        await stream.writeSSE({
          data: JSON.stringify(event),
        });
      }
    });
  }
);

// A new workspace forked from one of the account's published sites
// (main/services/fork.ts), saying how it's going as creating one does.
workspaceController.post(
  "/fork",
  zValidator("json", z.object({ siteId: z.string().min(1) })),
  async (ctx) => {
    const { siteId } = ctx.req.valid("json");
    const startedAt = Date.now();
    let step: string | null = null;
    track("workspace_fork_started", { site_id: siteId });

    return streamSSE(ctx, async (stream) => {
      // Cancelling is the renderer letting go of the stream. Under Electron's
      // protocol.handle that reaches only the response body, as onAbort; the
      // request's signal is how it ends anywhere else (see the conversation
      // stream in api/index.ts). Either stops the fork, which then clears up
      // after itself, its last events written to no one.
      const cancel = new AbortController();
      const stop = () => cancel.abort();
      stream.onAbort(stop);
      ctx.req.raw.signal.addEventListener("abort", stop, { once: true });
      if (stream.aborted || ctx.req.raw.signal.aborted) stop();
      for await (const event of forkPublishedSite(siteId, cancel.signal)) {
        if (event.type === "status") step = event.status;
        if (event.type === "done")
          track("workspace_fork_completed", {
            workspace_id: event.workspace.id,
            site_id: siteId,
            duration_ms: Date.now() - startedAt,
          });
        if (event.type === "error" && event.error.code === "CANCELLED")
          track("workspace_fork_cancelled", {
            site_id: siteId,
            step,
            duration_ms: Date.now() - startedAt,
          });
        else if (event.type === "error")
          track("workspace_fork_failed", {
            site_id: siteId,
            failed_step: step,
            error_code: event.error.code,
            duration_ms: Date.now() - startedAt,
          });
        await stream.writeSSE({ data: JSON.stringify(event) });
      }
    });
  },
);

workspaceController.get("/", async (ctx) => {
  const result = await listWorkspaces();

  if (result.isErr()) {
    const { status, code, message } = result.error;
    return ctx.json({ error: { code, message } }, status);
  }

  return ctx.json(result.value);
});

workspaceController.get(
  "/:workspaceId",
  zValidator("param", workspaceIdParamSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const result = await getWorkspace(workspaceId);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(result.value);
  }
);

workspaceController.delete(
  "/:workspaceId",
  zValidator("param", workspaceIdParamSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const result = await deleteWorkspace(workspaceId);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(result.value);
  }
);

// The canvas as last captured, for the workspace viewer. Its URL carries the
// workspace's thumbnailVersion, so a new capture is a new URL.
workspaceController.get(
  "/:workspaceId/thumbnail",
  zValidator("param", workspaceIdParamSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const jpeg = await readThumbnail(workspaceId);

    if (!jpeg) {
      return ctx.json({ error: { code: "NOT_FOUND", message: "No thumbnail yet" } }, 404);
    }

    return ctx.body(new Uint8Array(jpeg), 200, { "Content-Type": "image/jpeg" });
  }
);

// Conversation endpoints

workspaceController.get(
  "/:workspaceId/conversations",
  zValidator("param", workspaceIdParamSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const result = await listConversations(workspaceId);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(result.value);
  }
);

// Builds the workspace and publishes it to its cloud site, streaming each
// step as it goes; ends with the share page's URL, or why it couldn't.
workspaceController.post(
  "/:workspaceId/publish",
  zValidator("param", workspaceIdParamSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const before = await getWorkspace(workspaceId);
    const isFirstPublish = before.isOk() && !before.value.siteId;
    const startedAt = Date.now();

    return streamSSE(ctx, async (stream) => {
      // In order, and none lost to a reader that went away.
      let writing = Promise.resolve();
      const write = (event: PublishStreamEvent) => {
        writing = writing.then(() => stream.writeSSE({ data: JSON.stringify(event) })).catch(() => {});
      };
      try {
        // A request that joins a publish already going doesn't count it again.
        const joined = isPublishing(workspaceId);
        const result = await publishWorkspace(workspaceId, write);
        write(
          result.isOk()
            ? { type: "done", url: result.value.url }
            : { type: "error", code: result.error.code, message: result.error.message },
        );
        if (!joined) {
          const outcome = { workspace_id: workspaceId, is_first_publish: isFirstPublish, duration_ms: Date.now() - startedAt };
          if (result.isErr()) {
            track("publish_failed", { ...outcome, error_code: result.error.code });
          } else {
            const frames = await listComponents(workspaceId);
            track("publish_succeeded", { ...outcome, frame_count: frames.isOk() ? frames.value.length : null });
          }
        }
      } catch (error) {
        console.error("Publish failed:", error);
        write({ type: "error", code: "INTERNAL_ERROR", message: "Something went wrong while publishing. Try again." });
      }
      await writing;
    });
  }
);

// Dev Server endpoints

workspaceController.post(
  "/:workspaceId/dev-server",
  zValidator("param", workspaceIdParamSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const startedAt = Date.now();
    const result = await startDevServer(workspaceId);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      track("dev_server_failed", { workspace_id: workspaceId, error_code: code, duration_ms: Date.now() - startedAt });
      return ctx.json({ error: { code, message } }, status);
    }

    // A server that was already up answers with when it started: not a start.
    if (result.value.startedAt >= startedAt)
      track("dev_server_started", { workspace_id: workspaceId, startup_ms: Date.now() - startedAt });

    return ctx.json(result.value);
  }
);

workspaceController.delete(
  "/:workspaceId/dev-server",
  zValidator("param", workspaceIdParamSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const result = stopDevServer(workspaceId);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(result.value);
  }
);

workspaceController.get(
  "/:workspaceId/dev-server",
  zValidator("param", workspaceIdParamSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const result = getDevServerStatus(workspaceId);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(result.value);
  }
);

// Frame endpoints

const frameName = z.string().refine(isComponentName, "invalid component name");

const layoutSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  sized: z.boolean().optional(),
  autoHeight: z.boolean().optional(),
});

workspaceController.get(
  "/:workspaceId/frames",
  zValidator("param", workspaceIdParamSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const result = await listFrames(workspaceId);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(result.value);
  },
);

const createFramesSchema = z.object({
  frames: z.array(z.object({ name: frameName, source: z.string(), layout: layoutSchema })).min(1),
  page: z.number().int().optional(),
});

workspaceController.post(
  "/:workspaceId/frames",
  zValidator("param", workspaceIdParamSchema),
  zValidator("json", createFramesSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const { frames, page } = ctx.req.valid("json");
    const result = await createFrames(workspaceId, frames, page);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json({ created: result.value });
  },
);

const deleteFramesSchema = z.object({
  names: z.array(frameName).min(1),
  expected: z.array(z.object({ name: frameName, source: z.string() })).optional(),
});

// To the trash, answering with their sources, for the canvas's undo.
workspaceController.post(
  "/:workspaceId/frames/delete",
  zValidator("param", workspaceIdParamSchema),
  zValidator("json", deleteFramesSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const { names, expected } = ctx.req.valid("json");
    const result = await deleteFrames(workspaceId, names, expected);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(result.value);
  },
);

export const placeFramesSchema = z.object({
  layouts: z.array(layoutSchema.extend({ componentName: z.string().min(1) })),
});

// The frames that moved or were resized, not all of them.
workspaceController.patch(
  "/:workspaceId/frames",
  zValidator("param", workspaceIdParamSchema),
  zValidator("json", placeFramesSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const { layouts } = ctx.req.valid("json");
    const result = await placeFrames(workspaceId, layouts);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json({ ok: true });
  },
);

// Page endpoints

const pageName = z.string().trim().min(1).max(100);
const pageParamSchema = workspaceIdParamSchema.extend({ pageId: z.coerce.number().int() });

workspaceController.get(
  "/:workspaceId/pages",
  zValidator("param", workspaceIdParamSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const result = await listPages(workspaceId);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(result.value);
  },
);

workspaceController.post(
  "/:workspaceId/pages",
  zValidator("param", workspaceIdParamSchema),
  zValidator("json", z.object({ name: pageName.optional() })),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("param");
    const { name } = ctx.req.valid("json");
    const result = await createPage(workspaceId, name);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(result.value);
  },
);

workspaceController.patch(
  "/:workspaceId/pages/:pageId",
  zValidator("param", pageParamSchema),
  zValidator("json", z.object({ name: pageName })),
  async (ctx) => {
    const { workspaceId, pageId } = ctx.req.valid("param");
    const { name } = ctx.req.valid("json");
    const result = await renamePage(workspaceId, pageId, name);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json({ ok: true });
  },
);

// In the list: to just before another page, or to the end (null).
workspaceController.post(
  "/:workspaceId/pages/:pageId/move",
  zValidator("param", pageParamSchema),
  zValidator("json", z.object({ before: z.number().int().nullable() })),
  async (ctx) => {
    const { workspaceId, pageId } = ctx.req.valid("param");
    const { before } = ctx.req.valid("json");
    const result = await movePage(workspaceId, pageId, before);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json({ ok: true });
  },
);

workspaceController.delete(
  "/:workspaceId/pages/:pageId",
  zValidator("param", pageParamSchema),
  async (ctx) => {
    const { workspaceId, pageId } = ctx.req.valid("param");
    const result = await deletePage(workspaceId, pageId);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json({ ok: true });
  },
);

// Frames from other pages, to this one.
workspaceController.post(
  "/:workspaceId/pages/:pageId/frames",
  zValidator("param", pageParamSchema),
  zValidator("json", z.object({ names: z.array(frameName).min(1) })),
  async (ctx) => {
    const { workspaceId, pageId } = ctx.req.valid("param");
    const { names } = ctx.req.valid("json");
    const result = await moveFramesToPage(workspaceId, pageId, names);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json({ ok: true });
  },
);

workspaceController.get(
  "/:workspaceId/components/:componentName/source",
  zValidator("param", componentNameParamSchema),
  async (ctx) => {
    const { workspaceId, componentName } = ctx.req.valid("param");
    const result = await getComponentSource(workspaceId, componentName);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(result.value);
  }
);
