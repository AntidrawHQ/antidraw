import "./e2e-env"; // must stay the first import — see e2e-env.ts
import { fileURLToPath } from "node:url";
import { describe, test, expect, beforeAll } from "vitest";
import { migrate } from "drizzle-orm/libsql/migrator";
import { eq } from "drizzle-orm";
import { db } from "@/main/db";
import { comments, workspaces } from "@/main/api/schema";
import {
  addComment,
  clearCompleted,
  completeComment,
  editComment,
  listComments,
  removeComment,
  describeDrafts,
  markCommentsSent,
} from "@/main/api/services/comment.service";
import { createConversation } from "@/main/api/services/chat.service";
import { appEvents } from "@/main/lib/app-events";
import { conversationEvents } from "@/main/lib/conversation-store";
import type { AppEvent } from "@/shared/app-events";
import { splitComments } from "@/shared/utils/canvas-comments";
import { app } from "@/main/api";
import { withAppKey } from "./with-app-key";
import { listEdits, putEdit } from "@/main/api/services/edit.service";
import type { ElementInfo } from "@/agent/protocol";
import type { Style } from "@/shared/design";

const MIGRATIONS = fileURLToPath(new URL("../../db/drizzle", import.meta.url));
const workspaceId = crypto.randomUUID();

beforeAll(async () => {
  await migrate(db, { migrationsFolder: MIGRATIONS });
  await db.insert(workspaces).values({ id: workspaceId, name: "comments" });
});

const add = async (text: string, element: Record<string, unknown> | null = null) =>
  (await addComment(workspaceId, { componentName: "PricingCard", x: 132, y: 64, text, element }))._unsafeUnwrap();

const contextOf = (ids: number[], element: string | null = null) =>
  ids.map((id) => ({ id, element, preview: "https://localhost:5173/preview?componentName=PricingCard", frame: "1280×800" }));

// What a send does: the message from POST /comments/prompt, then the chat
// send's marking (POST /chat/message with commentIds), into `into` or a new chat.
const send = async (ids: number[], element: string | null = null, into?: string) => {
  const { ids: carried, prompt } = (await describeDrafts(workspaceId, contextOf(ids, element), into))._unsafeUnwrap();
  const conversationId = into ?? (await createConversation(workspaceId))._unsafeUnwrap().id;
  (await markCommentsSent(workspaceId, conversationId, carried))._unsafeUnwrap();
  return { conversationId, prompt };
};

// What main says changed, from here on.
const hearNews = () => {
  const heard: AppEvent[] = [];
  const listen = (event: AppEvent) => heard.push(event);
  appEvents.on("event", listen);
  return {
    heard,
    stop: () => {
      appEvents.off("event", listen);
      return heard;
    },
  };
};

const list = async () => (await listComments(workspaceId))._unsafeUnwrap();

describe("comments", () => {
  test("a set goes out, Claude marks it, and the next chat gets it as history", async () => {
    const c1 = await add("Tighten the gap between the price and the button");
    const c2 = await add("Make the whole thing pop more");
    expect((await editComment(workspaceId, c2.id, "  Make it pop  "))._unsafeUnwrap().text).toBe("Make it pop");

    const first = await send([c1.id, c2.id], "<element>\nelement: button\n</element>");
    expect((await list()).comments.map((c) => c.state)).toEqual(["sent", "sent"]);
    expect(first.prompt).toContain(`<comment id="${c1.id}" component="PricingCard"`);
    expect(first.prompt).toContain('frame="1280×800" at="132,64"');
    expect(first.prompt).not.toContain("<earlier>");
    expect(splitComments(first.prompt)?.comments).toEqual([
      { component: "PricingCard", text: "Tighten the gap between the price and the button" },
      { component: "PricingCard", text: "Make it pop" },
    ]);

    // Sent: no more editing.
    expect((await editComment(workspaceId, c1.id, "x")).isErr()).toBe(true);

    // Only this chat's comments are its to mark, and marking says so.
    expect((await completeComment(crypto.randomUUID(), c1.id, "nope")).isErr()).toBe(true);
    const news = hearNews();
    expect((await completeComment(first.conversationId, c1.id, "Gap 24 → 12px")).isOk()).toBe(true);
    expect(news.stop()).toEqual([{ type: "comments.changed", workspaceId }]);

    const now = await list();
    expect(now.chats).toEqual([{ conversationId: first.conversationId, n: 1, phase: "ended" }]);
    expect(now.comments.find((c) => c.id === c1.id)).toMatchObject({ state: "done", note: "Gap 24 → 12px" });

    // Clear completed takes c1 off the list; the chat keeps it as history.
    await clearCompleted(workspaceId);
    expect((await list()).comments.map((c) => c.id)).toEqual([c2.id]);

    const c3 = await add("Make Upgrade full width");
    const second = await send([c3.id]);
    expect(second.prompt).toContain("<earlier>");
    expect(second.prompt).toContain(
      `<comment id="${c1.id}" status="completed" note="Gap 24 → 12px">Tighten the gap between the price and the button</comment>`,
    );
    expect(second.prompt).toContain(`<comment id="${c2.id}" status="not marked done">Make it pop</comment>`);
    expect(splitComments(second.prompt)?.comments.map((c) => c.text)).toEqual(["Make Upgrade full width"]);
    expect((await list()).chats.map((c) => c.n)).toEqual([1, 2]);
  });

  test("a send into an open chat joins its set, and leaves it out of history", async () => {
    const a = await add("Make Upgrade full width");
    const first = await send([a.id]);
    const b = await add("And the secondary one too");
    const second = await send([b.id], null, first.conversationId);
    expect(second.prompt).not.toContain(`<comment id="${a.id}"`);
    const chat = (await list()).chats.filter((c) => c.conversationId === first.conversationId);
    expect(chat).toHaveLength(1);
  });

  test("the prompt changes nothing, and only a send's drafts go out, all or none", async () => {
    const c = await add("Swap the bullets for checkmarks");
    const d = await add("And the icons");
    const { ids } = (await describeDrafts(workspaceId, contextOf([c.id, d.id])))._unsafeUnwrap();
    expect(ids).toEqual([c.id, d.id]);
    expect((await list()).comments.filter((x) => ids.includes(x.id)).map((x) => x.state)).toEqual(["draft", "draft"]);

    // One of them went out meanwhile: the other isn't marked either.
    const chat = (await createConversation(workspaceId))._unsafeUnwrap().id;
    (await markCommentsSent(workspaceId, chat, [c.id]))._unsafeUnwrap();
    const both = await markCommentsSent(workspaceId, chat, [c.id, d.id]);
    expect(both.isErr() && both.error.status).toBe(409);
    expect((await list()).comments.find((x) => x.id === d.id)?.state).toBe("draft");

    // Nothing left to send: no message for it.
    expect((await describeDrafts(workspaceId, contextOf([c.id]))).isErr()).toBe(true);
  });

  test("the chat send refuses a message whose comments went out, before any turn", async () => {
    const c = await add("Make it pop");
    await send([c.id]);
    const res = await app.request("/api/chat/message", withAppKey({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "x", workspaceId, userMessageId: crypto.randomUUID(), commentIds: [c.id] }),
    }));
    expect(res.status).toBe(409);
  });

  test("a send refused for its edits leaves its comments drafts; edits need the chat's workspace too", async () => {
    const post = (body: Record<string, unknown>) =>
      app.request("/api/chat/message", withAppKey({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "x", workspaceId, userMessageId: crypto.randomUUID(), ...body }),
      }));
    const c = await add("Make it pop");
    const stale = await post({ commentIds: [c.id], editIds: [987654] });
    expect(stale.status).toBe(409);
    expect((await list()).comments.find((x) => x.id === c.id)?.state).toBe("draft");

    const base = { gap: 12 } as Style;
    const edit = putEdit(workspaceId, {
      componentName: "Card",
      element: { ref: { loc: "src/Card.tsx:3:5", index: 0, path: [0], tag: "div" } } as ElementInfo,
      name: "div",
      text: false,
      base,
      now: { ...base, gap: 16 },
      seen: null,
    })._unsafeUnwrap()!;
    const other = crypto.randomUUID();
    await db.insert(workspaces).values({ id: other, name: "other" });
    const elsewhere = (await createConversation(other))._unsafeUnwrap().id;
    const res = await post({ conversationId: elsewhere, editIds: [edit.id] });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("CONVERSATION_WORKSPACE_MISMATCH");
    expect(listEdits(workspaceId)._unsafeUnwrap().edits.map((e) => e.id)).toContain(edit.id);
  });

  test("a removed draft is gone; a removed sent one is only off the list", async () => {
    const draft = await add("draft");
    await removeComment(workspaceId, draft.id);
    expect(await db.select().from(comments).where(eq(comments.id, draft.id))).toEqual([]);

    const sent = await add("sent");
    await send([sent.id]);
    await removeComment(workspaceId, sent.id);
    const [row] = await db.select().from(comments).where(eq(comments.id, sent.id));
    expect(row?.clearedAt).toBeInstanceOf(Date);
    expect((await list()).comments.some((c) => c.id === sent.id)).toBe(false);
  });

  // The window that made the change shows it anyway: the others go by the news.
  test("a comment edited, sent, removed or cleared is news", async () => {
    const draft = await add("draft");
    const sent = await add("sent");
    const done = await add("done");
    const newsOf = async (change: () => Promise<{ isOk: () => boolean }>) => {
      const news = hearNews();
      expect((await change()).isOk()).toBe(true);
      return news.stop();
    };
    const once = [{ type: "comments.changed", workspaceId }];
    const chat = (await createConversation(workspaceId))._unsafeUnwrap().id;

    expect(await newsOf(() => editComment(workspaceId, draft.id, "reworded"))).toEqual(once);
    expect(await newsOf(() => markCommentsSent(workspaceId, chat, [sent.id, done.id]))).toEqual(once);
    expect(await newsOf(() => removeComment(workspaceId, draft.id))).toEqual(once);
    expect(await newsOf(() => removeComment(workspaceId, sent.id))).toEqual(once);
    (await completeComment(chat, done.id, "Done"))._unsafeUnwrap();
    expect(await newsOf(() => clearCompleted(workspaceId))).toEqual(once);
  });

  test("text spanning lines, and markup in it, reads back as written", async () => {
    const c = await add("first <b>line</b>\nsecond");
    const { prompt } = await send([c.id], "<element>\nelement: div\n</element>");
    expect(prompt).not.toContain("<b>");
    expect(splitComments(prompt)?.comments).toEqual([{ component: "PricingCard", text: "first <b>line</b>\nsecond" }]);
  });

  test("a comment chat moving on is news, its turn failing too, and another chat's isn't", async () => {
    const { conversationId } = await send([(await add("fails")).id]);
    const news = hearNews();
    const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

    conversationEvents.emit("state", conversationId, { state: "running" });
    await settled();
    expect(news.heard).toEqual([{ type: "comments.changed", workspaceId }]);
    // A failed turn ends its chat without a state change.
    conversationEvents.emit("error", conversationId, { error: "spawn failed" });
    await settled();
    expect(news.heard).toHaveLength(2);

    const plain = (await createConversation(workspaceId))._unsafeUnwrap().id;
    conversationEvents.emit("state", plain, { state: "running" });
    await settled();
    expect(news.stop()).toHaveLength(2);
  });
});
