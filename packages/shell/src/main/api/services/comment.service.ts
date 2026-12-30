import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  TransactionRollbackError,
} from "drizzle-orm";
import { ok, err } from "neverthrow";
import { db } from "@/main/db";
import { comments, type Comment } from "@/main/api/models/comment.model";
import { conversationEvents, getCliState } from "@/main/lib/conversation-store";
import { announce } from "@/main/lib/app-events";
import {
  commentRev,
  describeComments,
  type CommentContext,
  type EarlierSet,
  type NewCommentInput,
} from "@/shared/utils/canvas-comments";

// A set's chat, where it's got to: opening while the CLI spawns, running
// while it works or waits on the user, ended once it's idle. Read from
// memory, like a conversation's stream status.
export type ChatPhase = "opening" | "running" | "ended";

export type CommentChat = { conversationId: string; n: number; phase: ChatPhase };

// How many earlier sets a new chat is handed.
const HISTORY_SETS = 5;

const phaseOf = (conversationId: string): ChatPhase => {
  const state = getCliState(conversationId);
  return state === "spawning" ? "opening" : state === "idle" ? "ended" : "running";
};

const dbError = (message: string) =>
  err({ status: 500 as const, code: "DB_ERROR", message });

const notFound = (message: string) =>
  err({ status: 404 as const, code: "NOT_FOUND", message });

// Every set the workspace ever sent, cleared ones too, numbered in the order
// they went out: Chat 1, Chat 2…
const numberedSets = (rows: Comment[]) => {
  const first = new Map<string, number>();
  for (const c of rows)
    if (c.conversationId && c.sentAt) {
      const t = c.sentAt.getTime();
      if (!first.has(c.conversationId) || t < first.get(c.conversationId)!)
        first.set(c.conversationId, t);
    }
  return [...first]
    .sort((a, b) => a[1] - b[1])
    .map(([conversationId], i) => ({ conversationId, n: i + 1 }));
};

const workspaceComments = (workspaceId: string) =>
  db
    .select()
    .from(comments)
    .where(eq(comments.workspaceId, workspaceId))
    .orderBy(asc(comments.id));

// The list: what isn't cleared, and the chats of the sets it holds.
export const listComments = async (workspaceId: string) => {
  try {
    const rows = await workspaceComments(workspaceId);
    const shown = rows.filter((c) => !c.clearedAt);
    const held = new Set(shown.map((c) => c.conversationId));
    const chats: CommentChat[] = numberedSets(rows)
      .filter((s) => held.has(s.conversationId))
      .map((s) => ({ ...s, phase: phaseOf(s.conversationId) }));
    return ok({ comments: shown, chats });
  } catch (_e) {
    return dbError("Failed to list comments");
  }
};

export const addComment = async (
  workspaceId: string,
  input: Pick<Comment, "componentName" | "x" | "y" | "text" | "element">,
) => {
  try {
    const [row] = await db
      .insert(comments)
      .values({ workspaceId, ...input, text: input.text.trim() })
      .returning();
    announce({ type: "comments.changed", workspaceId });
    return ok(row!);
  } catch (_e) {
    return dbError("Failed to add comment");
  }
};

// Only a comment that hasn't gone out can be edited.
export const editComment = async (workspaceId: string, id: number, text: string) => {
  try {
    const [row] = await db
      .update(comments)
      .set({ text: text.trim() })
      .where(
        and(
          eq(comments.id, id),
          eq(comments.workspaceId, workspaceId),
          eq(comments.state, "draft"),
        ),
      )
      .returning();
    if (!row) return notFound("No such comment to edit");
    announce({ type: "comments.changed", workspaceId });
    return ok(row);
  } catch (_e) {
    return dbError("Failed to edit comment");
  }
};

// A draft goes for good; a sent one only leaves the list, and stays history.
export const removeComment = async (workspaceId: string, id: number) => {
  try {
    const where = and(eq(comments.id, id), eq(comments.workspaceId, workspaceId));
    const [deleted] = await db
      .delete(comments)
      .where(and(where, eq(comments.state, "draft")))
      .returning();
    const [cleared] = deleted
      ? [deleted]
      : await db
          .update(comments)
          .set({ clearedAt: new Date() })
          .where(and(where, isNull(comments.clearedAt)))
          .returning();
    if (!cleared) return notFound("No such comment");
    announce({ type: "comments.changed", workspaceId });
    return ok(true);
  } catch (_e) {
    return dbError("Failed to remove comment");
  }
};

// Completed comments off the list, from sets whose chats have ended, and
// those an outside agent closed (no chat to wait on).
export const clearCompleted = async (workspaceId: string) => {
  try {
    const done = await db
      .select({ id: comments.id, conversationId: comments.conversationId })
      .from(comments)
      .where(
        and(
          eq(comments.workspaceId, workspaceId),
          inArray(comments.state, ["done", "dismissed"]),
          isNull(comments.clearedAt),
        ),
      );
    const ids = done
      .filter((c) => (c.conversationId ? phaseOf(c.conversationId) === "ended" : true))
      .map((c) => c.id);
    if (ids.length) {
      await db
        .update(comments)
        .set({ clearedAt: new Date() })
        .where(inArray(comments.id, ids));
      announce({ type: "comments.changed", workspaceId });
    }
    return ok(true);
  } catch (_e) {
    return dbError("Failed to clear completed comments");
  }
};

// The message that sends drafts to a chat: them, and the other chats'
// earlier sets (`into`, the chat it's for, has its own). Reads only: the send
// itself is POST /chat/message, which marks them (markCommentsSent). The
// canvas describes the elements (`context`): only the frames can.
export const describeDrafts = async (
  workspaceId: string,
  context: CommentContext[],
  into?: string,
) => {
  try {
    const rows = await workspaceComments(workspaceId);
    const byId = new Map(context.map((c) => [c.id, c]));
    const drafts = rows.filter((c) => c.state === "draft" && byId.has(c.id));
    if (!drafts.length) return notFound("No comments to send");

    const earlier: EarlierSet[] = numberedSets(rows)
      .filter((s) => s.conversationId !== into)
      .slice(-HISTORY_SETS)
      .map(({ conversationId: id, n }) => ({
        n,
        comments: rows
          .filter((c) => c.conversationId === id)
          .map((c) => ({ id: c.id, text: c.text, done: c.state === "done", note: c.note })),
      }));

    const fresh: NewCommentInput[] = drafts.map((c) => ({
      ...byId.get(c.id)!,
      componentName: c.componentName,
      x: c.x,
      y: c.y,
      text: c.text,
    }));
    return ok({ ids: drafts.map((c) => c.id), prompt: describeComments(fresh, earlier) });
  } catch (_e) {
    return dbError("Failed to describe comments");
  }
};

// The drafts a message carries, sent into its chat: they're that chat's set
// from here on. All or none: if any isn't a draft any more (another send
// took it, or it was deleted), nothing is marked and the send must not go.
export const markCommentsSent = async (
  workspaceId: string,
  conversationId: string,
  ids: number[],
) => {
  try {
    await db.transaction(async (tx) => {
      const rows = await tx
        .update(comments)
        .set({ state: "sent", conversationId, sentAt: new Date() })
        .where(
          and(
            eq(comments.workspaceId, workspaceId),
            eq(comments.state, "draft"),
            inArray(comments.id, ids),
          ),
        )
        .returning({ id: comments.id });
      if (rows.length !== new Set(ids).size) tx.rollback();
    });
    announce({ type: "comments.changed", workspaceId });
    return ok(true);
  } catch (e) {
    if (e instanceof TransactionRollbackError)
      return err({ status: 409 as const, code: "COMMENTS_CHANGED", message: "Some of these comments were already sent or removed" });
    return dbError("Failed to mark comments sent");
  }
};

// Claude's report on one comment of its chat's set: done, and what changed.
// Marking one again replaces its note. A comment from another chat's set
// isn't this chat's to mark.
export const completeComment = async (
  conversationId: string,
  id: number,
  note: string,
) => {
  try {
    const [row] = await db
      .update(comments)
      .set({ state: "done", note: note.trim(), completedAt: new Date() })
      .where(and(eq(comments.id, id), eq(comments.conversationId, conversationId)))
      .returning();
    if (!row) return notFound(`Comment ${id} isn't one of this chat's`);
    announce({ type: "comments.changed", workspaceId: row.workspaceId });
    return ok(row);
  } catch (_e) {
    return dbError("Failed to complete comment");
  }
};

// An outside agent's report on a comment (main/mcp): done with what it
// changed, or dismissed with why. Only one no chat holds, a draft or one it
// closed before (marking it again replaces the note): a sent one is its
// chat's to mark. Closed this way it keeps no conversation, which is how the
// list tells it was an outside agent. `rev` is the comment as the agent read
// it (commentRev): one the user has reworded since stays open, as what it
// asks now wasn't read.
const closeOutside = async (
  workspaceId: string,
  id: number,
  rev: string,
  state: "done" | "dismissed",
  note: string,
) => {
  try {
    const where = and(eq(comments.id, id), eq(comments.workspaceId, workspaceId));
    const open = and(
      where,
      isNull(comments.conversationId),
      isNull(comments.clearedAt),
      inArray(comments.state, ["draft", "done", "dismissed"]),
    );
    const [read] = await db.select({ text: comments.text }).from(comments).where(open);
    if (!read) {
      const [held] = await db.select({ id: comments.id }).from(comments).where(and(where, isNotNull(comments.conversationId)));
      return notFound(
        held
          ? `Comment ${id} was sent to a chat in Antidraw, which handles it`
          : `No open comment ${id} in this workspace`,
      );
    }
    const reworded = err({
      status: 409 as const,
      code: "COMMENT_CHANGED",
      message: `Comment ${id} was reworded after it was read: get_comments has it as it is now`,
    });
    if (commentRev(read) !== rev) return reworded;
    // The text it was checked against, so a rewording in between isn't closed.
    const [row] = await db
      .update(comments)
      .set({ state, note: note.trim(), completedAt: new Date() })
      .where(and(open, eq(comments.text, read.text)))
      .returning();
    if (!row) return reworded;
    announce({ type: "comments.changed", workspaceId });
    return ok(row);
  } catch (_e) {
    return dbError("Failed to close comment");
  }
};

export const completeCommentOutside = (workspaceId: string, id: number, rev: string, note: string) =>
  closeOutside(workspaceId, id, rev, "done", note);

export const dismissCommentOutside = (workspaceId: string, id: number, rev: string, reason: string) =>
  closeOutside(workspaceId, id, rev, "dismissed", reason);

// A comment chat moving on is the list's news too: a set shows its chat's
// phase. Failing included: a turn that fails says only `error`, and its chat
// has ended.
const announceChat = async (conversationId: string) => {
  try {
    const [row] = await db
      .select({ workspaceId: comments.workspaceId })
      .from(comments)
      .where(eq(comments.conversationId, conversationId))
      .limit(1);
    if (row) announce({ type: "comments.changed", workspaceId: row.workspaceId });
  } catch (e) {
    console.error("Failed to look up the chat's comments:", e);
  }
};
conversationEvents.on("state", (conversationId) => void announceChat(conversationId));
conversationEvents.on("error", (conversationId) => void announceChat(conversationId));
