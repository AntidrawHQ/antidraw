import { queryOptions, skipToken, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Page } from "@/main/api";
import { usePagesStore } from "@/renderer/store/pages";
import { openPageOf } from "@/shared/utils/pages";
import { track } from "./analytics";
import { createPage, deletePage, listPages, movePage, renamePage } from "./api";
import { queryKeys } from "./query-keys";
import { unwrap } from "./unwrap";

// A workspace's pages, in order: main's, read from there. There's always one.

export const pagesQuery = (workspaceId: string | null) =>
  queryOptions({
    queryKey: queryKeys.pages.byWorkspace(workspaceId),
    queryFn: workspaceId ? () => unwrap(listPages(workspaceId)) : skipToken,
  });

export const usePages = (workspaceId: string | null) => useQuery(pagesQuery(workspaceId));

export const useOpenPage = (workspaceId: string | null) => {
  const { data: pages } = usePages(workspaceId);
  const picked = usePagesStore((s) => (workspaceId ? s.picked[workspaceId] : undefined));
  return pages && openPageOf(pages, picked);
};

/* ── Changes made here ─────────────────────────────────────────────────── */

// They go to main one at a time (`scope`), in the order they were made. Each
// may show in the list before main has answered, and the last one out reads
// the list again: until then main hasn't all of them, and its news waits too
// (app-events). One that failed is put right by that read.

// The list as a change leaves it. A read begun before would bring it back.
const setPages = async (queryClient: QueryClient, workspaceId: string, change: (pages: Page[]) => Page[]) => {
  const { queryKey } = pagesQuery(workspaceId);
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, (pages) => pages && change(pages));
};

const pageChange = (queryClient: QueryClient, workspaceId: string, action: string) => {
  const mutationKey = queryKeys.pages.byWorkspace(workspaceId);
  return {
    mutationKey,
    scope: { id: mutationKey.join() },
    onError: (error: Error) => void toast(error.message),
    onSettled: (_: unknown, error: Error | null) => {
      if (!error) track("pages_edited", { action });
      // This one is still counted.
      if (queryClient.isMutating({ mutationKey }) === 1) void queryClient.invalidateQueries({ queryKey: mutationKey });
    },
  };
};

export const useCreatePage = (workspaceId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...pageChange(queryClient, workspaceId, "create"),
    mutationFn: () => unwrap(createPage(workspaceId)),
    onSuccess: (page) =>
      // There already, and maybe renamed since, if a read had it first.
      setPages(queryClient, workspaceId, (pages) => (pages.some((p) => p.id === page.id) ? pages : [...pages, page])),
  });
};

export const useRenamePage = (workspaceId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...pageChange(queryClient, workspaceId, "rename"),
    mutationFn: ({ id, name }: Page) => unwrap(renamePage(workspaceId, id, name)),
    onMutate: ({ id, name }) =>
      setPages(queryClient, workspaceId, (pages) => pages.map((p) => (p.id === id ? { ...p, name } : p))),
  });
};

// To just before another page, or to the end (null).
export type PageMove = { id: string; before: string | null };

export const withMoved = (pages: Page[], { id, before }: PageMove) => {
  const page = pages.find((p) => p.id === id);
  if (!page || before === id) return pages;
  const rest = pages.filter((p) => p !== page);
  const at = rest.findIndex((p) => p.id === before);
  return at === -1 ? [...rest, page] : [...rest.slice(0, at), page, ...rest.slice(at)];
};

export const useMovePage = (workspaceId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...pageChange(queryClient, workspaceId, "reorder"),
    mutationFn: ({ id, before }: PageMove) => unwrap(movePage(workspaceId, id, before)),
    onMutate: (move) => setPages(queryClient, workspaceId, (pages) => withMoved(pages, move)),
  });
};

// Not shown before main has answered: a page a frame has just landed on
// isn't deleted.
export const useDeletePage = (workspaceId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...pageChange(queryClient, workspaceId, "delete"),
    mutationFn: (id: string) => unwrap(deletePage(workspaceId, id)),
    onSuccess: (_, id) => {
      const pages = queryClient.getQueryData(pagesQuery(workspaceId).queryKey) ?? [];
      const { picked, openPage } = usePagesStore.getState();
      // It was open: the one above it is, or, for the first, the one below.
      const at = pages.findIndex((p) => p.id === id);
      const beside = pages[at - 1] ?? pages[at + 1];
      if (at !== -1 && beside && openPageOf(pages, picked[workspaceId]).id === id) openPage(workspaceId, beside.id);
      return setPages(queryClient, workspaceId, (pages) => {
        const left = pages.filter((p) => p.id !== id);
        // There's always a page: main has one the window hasn't heard of yet.
        return left.length > 0 ? left : pages;
      });
    },
  });
};
