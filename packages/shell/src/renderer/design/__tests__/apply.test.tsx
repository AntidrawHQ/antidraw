// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ElementInfo } from "@/agent/protocol";
import type { Style } from "@/shared/design";
import type { EditedElement, EditList } from "@/shared/utils/canvas-edits";
import type { EditInput } from "@/renderer/lib/edit-ops";

// Apply's send ends while an edit made meanwhile is on its way to main: a read
// of main's list then would be without it.

const base = { gap: 0 } as Style;
const element = (loc: string): ElementInfo => ({
  ref: { loc, index: 0, path: [0], tag: "div" },
  callsite: null,
  tag: "div",
  id: "",
  classes: [],
  text: "",
  rect: { x: 0, y: 0, width: 300, height: 200 },
  margin: [0, 0, 0, 0],
  border: [0, 0, 0, 0],
  padding: [0, 0, 0, 0],
});
const input = (loc: string, gap: number): EditInput => ({
  componentName: "Card",
  element: element(loc),
  name: "div",
  text: false,
  base,
  now: { ...base, gap },
  seen: null,
});

const main = vi.hoisted(() => ({ list: { edits: [], applied: [] } as EditList, reads: 0, write: () => {}, endSend: () => {} }));

vi.mock("@/renderer/lib/api", async (original) => {
  const { ok } = await import("neverthrow");
  return {
    ...(await original<typeof import("@/renderer/lib/api")>()),
    listEdits: async () => {
      main.reads++;
      return ok(structuredClone(main.list));
    },
    editsPrompt: async (_: string, { context }: { context: { id: number }[] }) => ok({ ids: context.map((c) => c.id), prompt: "" }),
    // It reaches main when the test says.
    putEdit: (_: string, edit: EditInput) =>
      new Promise((resolve) => {
        main.write = () => {
          const saved: EditedElement = { ...edit, id: 2 };
          main.list.edits.push(saved);
          resolve(ok(saved));
        };
      }),
  };
});
vi.mock("@/renderer/hooks/use-send-to-chat", () => ({
  useSendToChat: () => ({
    isPending: false,
    send: () =>
      new Promise<string>((resolve) => {
        main.list = { edits: [], applied: [{ id: 1, conversationId: "chat", edits: main.list.edits }] };
        main.endSend = () => resolve("chat");
      }),
  }),
}));
vi.mock("@/renderer/hooks/use-composer-model", () => ({ useComposerModel: () => ({}) }));
vi.mock("@/renderer/lib/claude-code-ops", () => ({ useConversationMessages: () => ({}) }));
vi.mock("@/renderer/lib/analytics", () => ({ track: () => {} }));

const { useDesign } = await import("../use-design");
const { saveEdit } = await import("@/renderer/lib/edit-ops");
const { queryKeys } = await import("@/renderer/lib/query-keys");
const { useWorkspaceStore } = await import("@/renderer/store/workspace");

const WS = "8a3c2f00-0000-4000-8000-000000000003";
const queryKey = queryKeys.edits.byWorkspace(WS);
let root: Root;
let client: QueryClient;
let apply: () => Promise<void>;
const Panel = () => {
  apply = useDesign().apply;
  return null;
};
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 10))));
const gaps = () => client.getQueryData<EditList>(queryKey)?.edits.map((e) => e.now.gap);

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  main.list = { edits: [{ ...input("L0", 4), id: 1 }], applied: [] };
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  useWorkspaceStore.setState({ activeWorkspaceId: WS, activeConversationId: null });
  root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Panel />
      </QueryClientProvider>,
    ),
  );
  await settle();
  expect(gaps()).toEqual([4]);
});
afterEach(() => {
  act(() => root.unmount());
  client.clear();
});

it("an edit made while Apply sends stays as it is when the send ends", async () => {
  void apply();
  await settle();
  expect(gaps()).toEqual([]);

  saveEdit(client, WS, input("L1", 7));
  main.endSend();
  await settle();
  expect(gaps()).toEqual([7]);

  // Main has it: the list is read again, the set being applied with it.
  main.write();
  await settle();
  expect(client.getQueryData(queryKey)).toEqual(main.list);
});

it("with no edit on its way, the list is read again when the send ends", async () => {
  void apply();
  await settle();
  const before = main.reads;
  main.endSend();
  await settle();
  expect(main.reads).toBe(before + 1);
  expect(client.getQueryData(queryKey)).toEqual(main.list);
});
