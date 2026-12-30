// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactFlowProvider } from "@xyflow/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Comment } from "@/main/api";
import type { AppEvent } from "@/shared/app-events";

// A comment sent with ⌘↵ from a frame's own window: this window reads the list
// again and sends the drafts, the new one among them, whatever news of main's
// comes in while it reads.

const LOAD_MS = 40;
const main = vi.hoisted(() => ({ comments: [] as Comment[], sent: [] as (number[] | undefined)[] }));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

window.matchMedia ??= (() => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
})) as unknown as typeof window.matchMedia;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

vi.mock("@/renderer/lib/api", async (original) => {
  const { ok } = await import("neverthrow");
  return {
    ...(await original<typeof import("@/renderer/lib/api")>()),
    // Read when it's asked, answered after.
    listComments: async () => {
      const comments = structuredClone(main.comments);
      await wait(LOAD_MS);
      return ok({ comments, chats: [] });
    },
    commentsPrompt: async (_: string, { context }: { context: { id: number }[] }) =>
      ok({ ids: context.map((c) => c.id), prompt: "" }),
  };
});
vi.mock("@/renderer/hooks/use-send-to-chat", () => ({
  useSendToChat: () => ({
    isPending: false,
    send: async ({ commentIds }: { commentIds?: number[] }) => {
      main.sent.push(commentIds);
      return "chat";
    },
  }),
}));
vi.mock("@/renderer/hooks/use-composer-model", () => ({ useComposerModel: () => ({}) }));
vi.mock("@/renderer/lib/claude-code-ops", () => ({ useConversationMessages: () => ({}) }));
vi.mock("@/renderer/lib/analytics", () => ({ track: () => {} }));
vi.mock("@/renderer/canvas/Canvas", () => ({ frameNodeId: (name: string) => name, useFocusComponent: () => () => {} }));

const { CommentFlow } = await import("../CommentFlow");
const { onAppEvent } = await import("@/renderer/lib/app-events");
const { useWorkspaceStore } = await import("@/renderer/store/workspace");

const WS = "w";
const draft = (id: number) =>
  ({ id, workspaceId: WS, componentName: "Card", x: 0, y: 0, text: `comment ${id}`, element: null, state: "draft", note: null, conversationId: null }) as unknown as Comment;

let root: Root | null = null;
let queryClient: QueryClient;
let showFromFrame: (request: object) => void;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("electronAPI", {
    onCommentsShown: (listener: typeof showFromFrame) => {
      showFromFrame = listener;
      return () => {};
    },
  });
  useWorkspaceStore.setState({ activeWorkspaceId: WS, activeConversationId: null });
  main.comments = [draft(1)];
  main.sent = [];
  queryClient = new QueryClient({ defaultOptions: { queries: { networkMode: "always" } } });
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  queryClient.clear();
  vi.unstubAllGlobals();
});

const changed: AppEvent = { type: "comments.changed", workspaceId: WS };
const ready: AppEvent = { type: "stream.ready" };

it.each<{ name: string; loaded: boolean; news: AppEvent[] }>([
  { name: "no news", loaded: true, news: [] },
  { name: "news", loaded: true, news: [changed] },
  { name: "news twice", loaded: true, news: [changed, changed] },
  { name: "no news, in the list's first load", loaded: false, news: [] },
  { name: "news, in the list's first load", loaded: false, news: [changed] },
  { name: "the stream opening, in the list's first load", loaded: false, news: [ready] },
  { name: "the stream opening, then news, in the list's first load", loaded: false, news: [ready, changed] },
])("sends the new draft with $name while it reads", async ({ loaded, news }) => {
  const el = document.createElement("div");
  root = createRoot(el);
  await act(async () =>
    root!.render(
      <QueryClientProvider client={queryClient}>
        <ReactFlowProvider>
          <CommentFlow />
        </ReactFlowProvider>
      </QueryClientProvider>,
    ),
  );
  if (loaded) await act(() => wait(LOAD_MS * 2));

  main.comments = [draft(1), draft(7)];
  await act(async () => {
    showFromFrame({ workspaceId: WS, commentId: 7, send: true });
    // Each within the read the last one started.
    for (const event of news) {
      await wait(LOAD_MS / 4);
      onAppEvent(queryClient, event);
    }
    await wait(LOAD_MS * 3);
  });
  expect(main.sent).toEqual([[1, 7]]);
});
