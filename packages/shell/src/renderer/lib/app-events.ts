import { useEffect } from "react";
import { useQueryClient, type QueryClient, type QueryFilters, type QueryKey } from "@tanstack/react-query";
import type { AppEvent } from "@/shared/app-events";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { watchAppEvents } from "./api";
import { editsOnTheirWay } from "./edit-ops";
import { queryKeys } from "./query-keys";
import { requestThumbnail } from "./thumbnail";

// A load already under way may have read main before the change, so it's
// dropped for a new one. invalidateQueries alone does that only once there's
// data: a first load would go on, and its old answer would stand.
const reload = async (queryClient: QueryClient, queries: QueryFilters) => {
  await queryClient.cancelQueries(queries);
  await queryClient.invalidateQueries(queries);
};

// The edits, but for a workspace whose writes from here are on their way:
// main hasn't all of them yet, and the last one's end reads the list again.
const reloadEdits = (queryClient: QueryClient, queryKey: QueryKey) =>
  reload(queryClient, { queryKey, predicate: (query) => !editsOnTheirWay(query.queryKey[1] as string) });

// The pages, by the same rule: their changes from here (lib/page-ops) have the
// list's key.
const reloadPages = (queryClient: QueryClient, queryKey: QueryKey) =>
  reload(queryClient, { queryKey, predicate: (query) => queryClient.isMutating({ mutationKey: query.queryKey }) === 0 });

// What each piece of main's news reloads. A query nothing shows is only
// marked stale, and reloads when it's next shown.
export const onAppEvent = (queryClient: QueryClient, event: AppEvent) => {
  switch (event.type) {
    case "stream.ready": {
      void reload(queryClient, { queryKey: queryKeys.frames.all });
      void reloadPages(queryClient, queryKeys.pages.all);
      void reload(queryClient, { queryKey: queryKeys.userComponents.all });
      void reload(queryClient, { queryKey: queryKeys.comments.all });
      void reloadEdits(queryClient, queryKeys.edits.all);
      const { activeWorkspaceId } = useWorkspaceStore.getState();
      if (activeWorkspaceId) requestThumbnail(activeWorkspaceId);
      return;
    }
    case "frames.changed":
      void reload(queryClient, { queryKey: queryKeys.frames.byWorkspace(event.workspaceId) });
      // A component gone takes its frame without a load or a resize.
      requestThumbnail(event.workspaceId);
      return;
    case "pages.changed":
      void reloadPages(queryClient, queryKeys.pages.byWorkspace(event.workspaceId));
      return;
    case "source.changed":
      requestThumbnail(event.workspaceId);
      return;
    case "comments.changed":
      void reload(queryClient, { queryKey: queryKeys.comments.byWorkspace(event.workspaceId) });
      return;
    case "edits.changed":
      void reloadEdits(queryClient, queryKeys.edits.byWorkspace(event.workspaceId));
  }
};

// The window's one listener to main, for as long as the window is open. Every
// window's (routes/__root): a frame's own shows its comments.
export const useAppEvents = () => {
  const queryClient = useQueryClient();
  useEffect(() => watchAppEvents((event) => onAppEvent(queryClient, event)), [queryClient]);
};
