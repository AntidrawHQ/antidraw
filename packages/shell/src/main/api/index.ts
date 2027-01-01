import { Hono } from "hono";
export type {
  Conversation,
  Message,
  ConversationWithMessages,
  StreamStatus,
} from "./models/chat.model";
import type { Message } from "./models/chat.model";
export type { Workspace } from "./models/workspace.model";
export type { Comment, CommentState } from "./models/comment.model";
export type { ChatPhase, CommentChat } from "./services/comment.service";
export type { CreateWorkspaceResponse, ForkSiteResponse, PublishStreamEvent } from "./controllers/workspace.controller";
export type { ForkStatus } from "@/main/services/fork";
export type {
  CreateWorkspaceStatusCode,
  WorkspaceWithThumbnail,
} from "./services/workspace.service";
export type { DevServerState } from "@/main/lib/runtime-store";
export type { DevServerInfo } from "@/main/services/dev-server.service";
export type { EffortLevel, ModelInfo } from "./claude-code-ops";
export type { Account, AccountError, Features, PublishedSite } from "@/main/services/account.service";
export type {
  ComponentSource,
  DeletedComponent,
} from "./services/component.service";
export type { Frame, NewFrame } from "./services/frames.service";
export type { Page } from "./services/pages.service";
import { zValidator } from "@hono/zod-validator";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type {
  SDKPartialAssistantMessage,
} from "@anthropic-ai/claude-agent-sdk";
import {
  generateTitle,
  getSupportedModels,
} from "@/main/api/claude-code-ops";
import {
  createConversation,
  resolveOrCreateConversation,
  updateConversationTitleAndSummary,
  deleteMessage,
  getConversation,
  getMessagesAfterSeq,
  getUndeliveredPromptIds,
} from "./services/chat.service";
import {
  subscribe,
  getPending,
  getPendingQuestionIds,
  getAwaitingAck,
  getPartial,
  getCliState,
  interrupt,
  cancelQueued,
  type StreamEvent,
} from "@/main/lib/conversation-store";
export type { StreamEvent } from "@/main/lib/conversation-store";
export type { AnswerQuestionError } from "./ask-user-question";
import { runTurn } from "./turn";
import { answerQuestion, declineQuestion } from "./ask-user-question";
import { workspaceController } from "./controllers/workspace.controller";
import { preferenceController } from "./controllers/preference.controller";
import { claudeCliInteractionsController } from "./controllers/claude-cli-interactions.controller";
import { accountController } from "./controllers/account.controller";
import { mcpSetupController } from "./controllers/mcp-setup.controller";
import { commentController } from "./controllers/comment.controller";
import { markCommentsSent } from "./services/comment.service";
import { editController } from "./controllers/edit.controller";
import { eventController } from "./controllers/event.controller";
import { checkEditsPending, markEditsApplied, restoreApplied } from "./services/edit.service";
import { requireAppKey } from "@/main/lib/app-key";

const api = new Hono();

// Every route, before any other: see app-key.ts.
api.use(requireAppKey);

api.route("/workspaces", workspaceController);
api.route("/workspaces", commentController);
api.route("/workspaces", editController);
api.route("/events", eventController);
api.route("/preferences", preferenceController);
api.route("/claude-cli", claudeCliInteractionsController);
api.route("/account", accountController);
api.route("/mcp-setup", mcpSetupController);

const imageAttachmentSchema = z.object({
  data: z.string(),
  mediaType: z.enum(["image/png", "image/jpeg", "image/gif", "image/webp"]),
});

export const effortLevelSchema = z.enum([
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

const chatMessageSchema = z.object({
  message: z.string().min(1),
  workspaceId: z.uuid(),
  conversationId: z.string().uuid().optional(),
  userMessageId: z.string().uuid(),
  images: z.array(imageAttachmentSchema).optional(),
  model: z.string().min(1).optional(),
  effort: effortLevelSchema.optional(),
  // Canvas comments the message carries (a <canvas-comments> block from
  // POST /comments/prompt): marked sent into this chat before the turn
  // starts, or the send is refused.
  commentIds: z.array(z.number().int()).min(1).optional(),
  // Design edits the message applies (a <canvas-edits> block from POST
  // /edits/prompt): handed to this chat before the turn starts, or the send
  // is refused.
  editIds: z.array(z.number().int()).min(1).optional(),
});

export type ChatMessage = z.infer<typeof chatMessageSchema>;

api.post(
  "/chat/message",
  zValidator("json", chatMessageSchema),
  async (ctx) => {
    const { message, workspaceId, conversationId, userMessageId, images, model, effort, commentIds, editIds } =
      ctx.req.valid("json");

    const conversationRes = await resolveOrCreateConversation(
      workspaceId,
      conversationId,
    );

    if (conversationRes.isErr()) {
      const { status, code, message } = conversationRes.error;
      return ctx.json({ error: { code, message } }, status);
    }

    const conversation = conversationRes.value;

    // The comments and edits are the workspace's, so the chat must be too.
    if ((commentIds || editIds) && conversation.workspaceId !== workspaceId)
      return ctx.json({ error: { code: "CONVERSATION_WORKSPACE_MISMATCH", message: "The chat is another workspace's" } }, 409);

    // Checked before the comments are marked: a send refused for its edits
    // must leave the comments as they were.
    const pendingEdits = editIds ? checkEditsPending(workspaceId, editIds) : null;
    if (pendingEdits?.isErr()) {
      const { status, code, message } = pendingEdits.error;
      return ctx.json({ error: { code, message } }, status);
    }

    if (commentIds) {
      const marked = await markCommentsSent(workspaceId, conversation.id, commentIds);
      if (marked.isErr()) {
        const { status, code, message } = marked.error;
        return ctx.json({ error: { code, message } }, status);
      }
    }

    if (editIds) {
      // Checked above; marking the comments could have let another send
      // take them meanwhile, so this can still refuse.
      const applied = markEditsApplied(workspaceId, conversation.id, editIds, userMessageId);
      if (applied.isErr()) {
        const { status, code, message } = applied.error;
        return ctx.json({ error: { code, message } }, status);
      }
    }

    runTurn({
      conversation,
      workspaceId,
      message,
      userMessageId,
      images,
      options: { model, effort },
    }).catch(console.error);

    return ctx.json({ conversationId: conversation.id }, 202);
  },
);

api.get(
  "/chat/:conversationId",
  zValidator(
    "param",
    z.object({
      conversationId: z.uuid(),
    }),
  ),
  async (ctx) => {
    const { conversationId } = ctx.req.valid("param");

    const conversation = await getConversation(conversationId, {
      includeMessages: true,
    });

    if (conversation.isErr()) {
      const { status, code, message } = conversation.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(conversation.value);
  },
);

// `afterSeq` is the last message seq the subscriber already has. Present, it
// asks for the transcript after that point to be replayed before live events
// start; absent, there is no replay. A resuming client passes it so a drop
// costs it nothing, and a first-time subscriber passes it too — the gap
// between GET /chat/:id reading the DB and this route attaching its listener
// is the same gap, just a smaller one.
const streamQuerySchema = z.object({
  afterSeq: z.coerce.number().int().nonnegative().optional(),
});

api.get(
  "/chat/:conversationId/stream",
  zValidator("param", z.object({ conversationId: z.uuid() })),
  zValidator("query", streamQuerySchema),
  async (ctx) => {
    const { conversationId } = ctx.req.valid("param");
    const { afterSeq } = ctx.req.valid("query");

    const conversation = await getConversation(conversationId);
    if (conversation.isErr()) {
      const { status, code, message } = conversation.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return streamSSE(ctx, async (stream) => {
      // Order on the wire is call order: writeSSE hands each frame to the
      // stream's writer in the order it was called, and the writer queues.
      // A write to a subscriber that has gone is swallowed inside Hono, so
      // there is nothing to catch here — the teardown hooks below are what
      // answer for a departure.
      const send = (event: StreamEvent) => {
        void stream.writeSSE({ data: JSON.stringify(event) });
      };

      // Attach first, and let live events straight through. Reading the
      // backlog before attaching would lose anything emitted in between;
      // attaching first turns that gap into an overlap, and the renderer
      // absorbs the overlap: messages dedup by id and sort by seq, so it does
      // not matter that a live message can land here ahead of older rows.
      const unsubscribe = subscribe(conversationId, send);

      // Two hooks for one teardown, because the one that is easy to test is
      // not the one that fires in the app. `req.signal` is the ending Hono
      // gives a caller-supplied AbortSignal, which is how the tests drive
      // this route. Under Electron's protocol.handle it is dead: the
      // handler's Request is built as `new Request(url, { headers, method,
      // referrer, body, duplex })` with no signal at all, so it owns one
      // nothing holds a controller for — it stays unfired through a
      // renderer-side fetch abort and even through destroying the renderer
      // outright (verified against 39.2.7). What that abort does reach is the
      // response body, which Hono cancels and surfaces as onAbort. That is
      // the hop that detaches these listeners in production; without it every
      // conversation opened keeps a live subscriber for the rest of the
      // session, serialising each event into a dead stream whose failed
      // writes Hono swallows.
      //
      // Both can fire for one request. Unsubscribing twice is a no-op:
      // EventEmitter.off finds nothing the second time.
      ctx.req.raw.signal.addEventListener("abort", unsubscribe);
      stream.onAbort(unsubscribe);

      // Both hooks answer a departure; the finally answers an unwind. A
      // rejection below would be caught by Hono, which closes the stream —
      // close, not abort, so neither hook fires: the body ends cleanly, the
      // client sees a resumable drop, and the listeners would stay attached
      // for the life of the process, serialising every later event into a
      // dead writer whose failed writes Hono swallows. The park at the
      // bottom never settles, so this finally cannot fire on the happy path
      // — it exists for the throw that is not supposed to happen.
      try {
        if (afterSeq !== undefined) {
          const backlog = await getMessagesAfterSeq(conversationId, afterSeq);
          if (backlog.isErr()) {
            // A failed replay is not a failed connection: the live half has
            // no DB dependency, and the seeds below still describe the
            // present. The client's cursor only advances on a clean end, so
            // the rows this read owed it are owed by the next attach instead.
            console.error(
              `Backlog replay failed for ${conversationId}:`,
              backlog.error.message,
            );
          } else {
            for (const message of backlog.value)
              send({ type: "message", message });
          }
        }

        // Seeds go last and are read now, after the await, so everything ahead
        // of them on the wire is older than they are. They are whole-state, so
        // arriving last is what makes them right: an assistant message that
        // came through before them — backlog or live — makes the renderer drop
        // its live block, and the seed then installs whichever block is in
        // flight now, or none.
        send({ type: "state", state: getCliState(conversationId) });
        send({ type: "queue", userMessageIds: getPending(conversationId) });
        send({
          type: "questions",
          toolUseIds: getPendingQuestionIds(conversationId),
        });
        send({ type: "livePartial", livePartial: getPartial(conversationId) });

        // Park until the subscriber leaves — and then RETURN. Returning is
        // the point: it is what lets Hono's own `finally { stream.close() }`
        // end the body, and what lets the finally below run on the ordinary
        // path instead of only on a throw. A promise with no resolver left
        // both unreachable and retained this frame for the life of the
        // process, one per conversation ever streamed.
        //
        // Both hooks, because they answer in different runtimes: onAbort is
        // the one that fires under Electron's protocol.handle, the request
        // signal is the one that fires everywhere else. Same pair the detach
        // above registers, for the same reason.
        //
        // The pre-check is not defensive noise. onAbort pushes onto a list
        // that abort() drains exactly once, with no already-aborted check, so
        // a listener registered afterwards is never called — and the backlog
        // read above is an await the subscriber can leave during. Without
        // this, the fix reinstates the hang it removes, on a narrower window.
        await new Promise<void>((resolve) => {
          if (stream.aborted || stream.closed || ctx.req.raw.signal.aborted) {
            resolve();
            return;
          }
          const leave = () => resolve();
          stream.onAbort(leave);
          ctx.req.raw.signal.addEventListener("abort", leave, { once: true });
        });
      } finally {
        unsubscribe();
      }
    });
  },
);

api.get("/models", async (ctx) => {
  try {
    const models = await getSupportedModels();
    return ctx.json({ models });
  } catch (e) {
    console.error("Failed to load model catalog:", e);
    return ctx.json(
      {
        error: {
          code: "MODEL_CATALOG_ERROR",
          message: "Failed to load model catalog",
        },
      },
      500,
    );
  }
});

api.delete(
  "/chat/:conversationId/stream",
  zValidator("param", z.object({ conversationId: z.uuid() })),
  async (ctx) => {
    const { conversationId } = ctx.req.valid("param");

    if (await interrupt(conversationId)) {
      return ctx.json({ cancelled: true });
    }

    return ctx.json({ cancelled: false }, 404);
  },
);

api.delete(
  "/chat/:conversationId/message/:userMessageId",
  zValidator(
    "param",
    z.object({ conversationId: z.uuid(), userMessageId: z.uuid() }),
  ),
  async (ctx) => {
    const { conversationId, userMessageId } = ctx.req.valid("param");

    const cancelled = await cancelQueued(conversationId, userMessageId);
    if (!cancelled) {
      return ctx.json({ cancelled: false });
    }
    // Design edits it was applying are pending again.
    restoreApplied(userMessageId);

    const deleted = await deleteMessage(userMessageId);
    if (deleted.isErr()) {
      console.error("Failed to delete cancelled message row:", deleted.error);
    }

    return ctx.json({ cancelled: true });
  },
);

// A question the CLI is blocked on (AskUserQuestion), answered or declined.
// Both settle the CLI's waiting can_use_tool request through the store, which
// emits the `questions` event that takes the card down. 404 when nothing is
// waiting under that id — answered already, cancelled by Stop, or the turn
// ended — and the renderer's cache hears the same from that event.
const questionParamSchema = z.object({
  conversationId: z.uuid(),
  toolUseId: z.string().min(1),
});

const answerQuestionSchema = z.object({
  answers: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
});

api.post(
  "/chat/:conversationId/question/:toolUseId",
  zValidator("param", questionParamSchema),
  zValidator("json", answerQuestionSchema),
  (ctx) => {
    const { conversationId, toolUseId } = ctx.req.valid("param");
    const { answers } = ctx.req.valid("json");

    const answered = answerQuestion(conversationId, toolUseId, answers);
    if (answered.isErr()) {
      const { status, code, message } = answered.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json({ answered: true });
  },
);

api.delete(
  "/chat/:conversationId/question/:toolUseId",
  zValidator("param", questionParamSchema),
  (ctx) => {
    const { conversationId, toolUseId } = ctx.req.valid("param");

    if (declineQuestion(conversationId, toolUseId)) {
      return ctx.json({ declined: true });
    }

    return ctx.json({ declined: false }, 404);
  },
);

// Prompts the CLI never received: persisted, never acked, and not held
// pending by a live handle. Computed here, never stored. The set only grows,
// and only when the CLI fails — the renderer asks once per open and again on
// `error`, so this is not on any hot path.
api.get(
  "/chat/:conversationId/undelivered",
  zValidator("param", z.object({ conversationId: z.uuid() })),
  async (ctx) => {
    const { conversationId } = ctx.req.valid("param");

    // Held first. Read the other way round, an ack landing between the
    // two reads shows a null row that is no longer held — reported
    // failed, with nothing later to correct it. This order can only hide a
    // failure, and a failure always emits `error`, which refetches.
    const pending = new Set(getAwaitingAck(conversationId));
    const undelivered = await getUndeliveredPromptIds(conversationId);
    if (undelivered.isErr()) {
      const { status, code, message } = undelivered.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json({
      failedUserMessageIds: undelivered.value.filter((id) => !pending.has(id)),
    });
  },
);

const createConversationSchema = z.object({
  workspaceId: z.uuid(),
});

api.post(
  "/chat/conversation",
  zValidator("json", createConversationSchema),
  async (ctx) => {
    const { workspaceId } = ctx.req.valid("json");
    const result = await createConversation(workspaceId);

    if (result.isErr()) {
      const { status, code, message } = result.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json(result.value, 201);
  },
);

const generateTitleSchema = z.object({
  firstMessage: z.string().min(1),
});

api.post(
  "/chat/:conversationId/generate-title",
  zValidator("param", z.object({ conversationId: z.uuid() })),
  zValidator("json", generateTitleSchema),
  async (ctx) => {
    const { conversationId } = ctx.req.valid("param");
    const { firstMessage } = ctx.req.valid("json");

    const result = await generateTitle(firstMessage);

    if (result.isErr()) {
      return ctx.json(
        { error: { code: result.error, message: "Failed to generate title" } },
        500,
      );
    }

    const { title, summary } = result.value;
    const updateResult = await updateConversationTitleAndSummary(
      conversationId,
      title,
      summary,
    );

    if (updateResult.isErr()) {
      const { status, code, message } = updateResult.error;
      return ctx.json({ error: { code, message } }, status);
    }

    return ctx.json({ title, summary });
  },
);

export const app = new Hono();
app.route("/api", api);
