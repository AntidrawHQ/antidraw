import { queryOptions, skipToken, useQuery } from "@tanstack/react-query";
import { listPages } from "./api";
import { queryKeys } from "./query-keys";

// A workspace's pages, in order: main's, read from there. There's always one.

export const pagesQuery = (workspaceId: string | null) =>
  queryOptions({
    queryKey: queryKeys.pages.byWorkspace(workspaceId),
    queryFn: workspaceId ? () => readPages(workspaceId) : skipToken,
  });

const readPages = async (workspaceId: string) => {
  const result = await listPages(workspaceId);
  if (result.isErr()) throw new Error(result.error.message);
  return result.value;
};

export const usePages = (workspaceId: string | null) => useQuery(pagesQuery(workspaceId));
