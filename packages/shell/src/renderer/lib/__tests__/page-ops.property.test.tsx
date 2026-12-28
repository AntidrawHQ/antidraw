// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import fc from "fast-check";
import { err, ok } from "neverthrow";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Page } from "@/main/api";

// The window's changes to the pages, against a main that takes its time: each
// request, answer and piece of news arrives when it does, some requests fail,
// and an agent changes the pages meanwhile. Whatever comes when, the window
// ends with main's list, and a name typed here never goes back to an older
// one on the way.

const RUNS = Number(process.env.RUNS ?? 100);

type Op =
  | { type: "rename" | "remove"; page: number }
  | { type: "move"; page: number; before: number | null }
  | { type: "create" }
  | { type: "agent"; does: "create" | "remove" | "reverse"; page: number };
type Step = { op: Op; gap: number; there: number; back: number; news: number; fails: boolean };

const main = vi.hoisted(() => ({ pages: [] as Page[], made: 0, step: { there: 0, back: 0, news: 0, fails: false }, tell: () => {} }));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

vi.mock("sonner", () => ({ toast: Object.assign(() => {}, { dismiss: () => {} }) }));
vi.mock("../analytics", () => ({ track: () => {} }));
vi.mock("../api", async (original) => {
  // As main does it: one change, its news, its answer.
  const request = async <T,>(change: () => T | null) => {
    const { there, back, news, fails } = main.step;
    await wait(there);
    const result = fails ? null : change();
    if (result !== null) setTimeout(() => main.tell(), news);
    await wait(back);
    return result === null ? err({ status: 500, code: "NO", message: "no" }) : ok(result);
  };
  const has = (id: string) => main.pages.some((p) => p.id === id);
  return {
    ...(await original<object>()),
    listPages: async () => {
      const { there, back } = main.step;
      await wait(there);
      const pages = [...main.pages];
      await wait(back);
      return ok(pages);
    },
    createPage: () => request(() => add()),
    renamePage: (_: string, id: string, name: string) =>
      request(() => (has(id) ? (main.pages = main.pages.map((p) => (p.id === id ? { id, name } : p))) : null)),
    movePage: (_: string, id: string, before: string | null) =>
      request(() => {
        if (!has(id) || (before !== null && !has(before))) return null;
        if (before === id) return true;
        const page = main.pages.find((p) => p.id === id)!;
        const rest = main.pages.filter((p) => p.id !== id);
        rest.splice(before === null ? rest.length : rest.findIndex((p) => p.id === before), 0, page);
        main.pages = rest;
        return true;
      }),
    deletePage: (_: string, id: string) => request(() => (has(id) ? drop(id) : null)),
  };
});
const add = () => {
  const page = { id: `m${++main.made}`, name: `Page ${main.made}` };
  main.pages = [...main.pages, page];
  return page;
};
const drop = (id: string) => (main.pages.length > 1 ? (main.pages = main.pages.filter((p) => p.id !== id)) : null);

const { pagesQuery, useCreatePage, useDeletePage, useMovePage, usePages, useRenamePage } = await import("../page-ops");
const { onAppEvent } = await import("../app-events");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const ms = fc.integer({ min: 0, max: 40 });
const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ type: fc.constant("rename" as const), page: fc.nat(4) }) },
  { weight: 3, arbitrary: fc.record({ type: fc.constant("move" as const), page: fc.nat(4), before: fc.option(fc.nat(4)) }) },
  { weight: 1, arbitrary: fc.record({ type: fc.constant("remove" as const), page: fc.nat(4) }) },
  { weight: 2, arbitrary: fc.constant({ type: "create" as const }) },
  { weight: 2, arbitrary: fc.record({ type: fc.constant("agent" as const), does: fc.constantFrom("create" as const, "remove" as const, "reverse" as const), page: fc.nat(4) }) },
);
const step: fc.Arbitrary<Step> = fc.record({ op, gap: ms, there: ms, back: ms, news: ms, fails: fc.nat(5).map((n) => n === 0) });

// Found by these tests, and kept: each came up once in a thousand or more.
const at = (op: Op, times: Partial<Step> = {}): Step => ({ op, gap: 0, there: 0, back: 0, news: 0, fails: false, ...times });
// The last page the window knew of is deleted, and main has a newer one.
const LAST_KNOWN = [
  at({ type: "agent", does: "remove", page: 1 }),
  at({ type: "remove", page: 0 }, { gap: 2, back: 3 }),
  at({ type: "remove", page: 0 }),
  at({ type: "agent", does: "create", page: 0 }),
  at({ type: "create" }, { gap: 3 }),
  at({ type: "rename", page: 0 }),
];
// A new page is read, and renamed, before main's answer to its making.
const NAMED_BEFORE_MADE = [
  at({ type: "create" }, { gap: 3, there: 2 }),
  at({ type: "create" }, { gap: 3, back: 4 }),
  at({ type: "rename", page: 4 }),
  at({ type: "agent", does: "create", page: 0 }),
];

let n = 0;
const run = async (steps: Step[]) => {
  const ws = `prop-${n++}`;
  main.pages = [1, 2, 3].map((i) => ({ id: `p${i}`, name: `Page ${i}` }));
  main.step = { there: 0, back: 0, news: 0, fails: false };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { networkMode: "always" } } });
  main.tell = () => onAppEvent(client, { type: "pages.changed", workspaceId: ws });
  const { queryKey } = pagesQuery(ws);

  let doing!: { create: ReturnType<typeof useCreatePage>; rename: ReturnType<typeof useRenamePage>; move: ReturnType<typeof useMovePage>; remove: ReturnType<typeof useDeletePage> };
  const Window = () => {
    usePages(ws);
    doing = { create: useCreatePage(ws), rename: useRenamePage(ws), move: useMovePage(ws), remove: useDeletePage(ws) };
    return null;
  };
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<QueryClientProvider client={client}><Window /></QueryClientProvider>));
  await act(async () => void (await vi.advanceTimersByTimeAsync(10)));

  // Every name each page has had in the window, in turn, and those typed.
  const seen = new Map<string, string[]>();
  const typed = new Map<string, string[]>();
  const look = () => {
    const list = client.getQueryData(queryKey) ?? [];
    // The canvas is a page's: there's always one.
    if (list.length === 0) throw new Error("no pages");
    for (const { id, name } of list) {
      const names = seen.get(id) ?? [];
      if (names.at(-1) !== name) seen.set(id, [...names, name]);
    }
  };
  look();
  const stop = client.getQueryCache().subscribe(look);

  for (const [i, { op, gap, ...step }] of steps.entries()) {
    main.step = step;
    const list = client.getQueryData(queryKey)!;
    const at = (page: number) => list[page % list.length]!.id;
    await act(async () => {
      if (op.type === "create") doing.create.mutate();
      if (op.type === "rename") {
        const id = at(op.page);
        typed.set(id, [...(typed.get(id) ?? []), `typed ${i}`]);
        doing.rename.mutate({ id, name: `typed ${i}` });
      }
      if (op.type === "move") doing.move.mutate({ id: at(op.page), before: op.before === null ? null : at(op.before) });
      if (op.type === "remove") doing.remove.mutate(at(op.page));
      if (op.type === "agent") {
        if (op.does === "create") add();
        if (op.does === "remove") drop(main.pages[op.page % main.pages.length]!.id);
        if (op.does === "reverse") main.pages = [...main.pages].reverse();
        setTimeout(main.tell, step.news);
      }
      await vi.advanceTimersByTimeAsync(gap);
    });
  }
  await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
  stop();
  const left = { shown: client.getQueryData(queryKey), changing: client.isMutating(), reading: client.isFetching() };
  await act(async () => root.unmount());
  client.clear();
  return { left, seen, typed };
};

it("ends with main's list, whatever came when and whatever failed", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 12 }), async (steps) => {
      const { left } = await run(steps);
      expect(left).toEqual({ shown: main.pages, changing: 0, reading: 0 });
    }),
    { numRuns: RUNS, examples: [[LAST_KNOWN], [NAMED_BEFORE_MADE]] },
  );
}, 60_000);

it("never shows an older name again after one typed here", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(step.map((s) => ({ ...s, fails: false })), { minLength: 1, maxLength: 12 }), async (steps) => {
      const { seen, typed } = await run(steps);
      for (const [id, names] of seen) {
        // In the order typed, each once. (One may be passed over: typed
        // before the page's removal was heard of.)
        const order = names.map((name) => (typed.get(id) ?? []).indexOf(name));
        expect([id, names, order]).toEqual([id, names, [...new Set(order)].sort((a, b) => a - b)]);
      }
    }),
    { numRuns: RUNS, examples: [[LAST_KNOWN], [NAMED_BEFORE_MADE]] },
  );
}, 60_000);
