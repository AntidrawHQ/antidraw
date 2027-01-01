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
// data: a first load would go on, and its old answer would stand. Silent, and
// the new one started at once (no await between), so whoever awaits the old one
// (CommentFlow's send) gets the new one's answer, not the list from before
// (needs query-core 5.105.2).
const reload = (queryClient: QueryClient, queries: QueryFilters) => {
  void queryClient.cancelQueries(queries, { silent: true });
  void queryClient.invalidateQueries(queries);
};

// The edits, but for a workspace whose writes from here are on their way:
// main hasn't all of them yet, and the last one's end reads the list again.
const reloadEdits = (queryClient: QueryClient, queryKey: QueryKey) =>
  reload(queryClient, { queryKey, predicate: (query) => !editsOnTheirWay(query.queryKey[1] as string) });

// What each piece of main's news reloads. A query nothing shows is only
// marked stale, and reloads when it's next shown.
export const onAppEvent = (queryClient: QueryClient, event: AppEvent) => {
  switch (event.type) {
    case "stream.ready": {
      reload(queryClient, { queryKey: queryKeys.frames.all });
      reload(queryClient, { queryKey: queryKeys.pages.all });
      reload(queryClient, { queryKey: queryKeys.userComponents.all });
      reload(queryClient, { queryKey: queryKeys.comments.all });
      reloadEdits(queryClient, queryKeys.edits.all);
      const { activeWorkspaceId } = useWorkspaceStore.getState();
      if (activeWorkspaceId) requestThumbnail(activeWorkspaceId);
      return;
    }
    case "frames.changed":
      reload(queryClient, { queryKey: queryKeys.frames.byWorkspace(event.workspaceId) });
      // The one the Code panel shows may be what went, or came back.
      reload(queryClient, { queryKey: queryKeys.userComponents.sources(event.workspaceId) });
      // A component gone takes its frame without a load or a resize.
      requestThumbnail(event.workspaceId);
      return;
    case "pages.changed":
      reload(queryClient, { queryKey: queryKeys.pages.byWorkspace(event.workspaceId) });
      return;
    case "source.changed":
      // The Code panel's. The frames show it themselves.
      reload(queryClient, { queryKey: queryKeys.userComponents.sources(event.workspaceId) });
      requestThumbnail(event.workspaceId);
      return;
    case "comments.changed":
      reload(queryClient, { queryKey: queryKeys.comments.byWorkspace(event.workspaceId) });
      return;
    case "edits.changed":
      reloadEdits(queryClient, queryKeys.edits.byWorkspace(event.workspaceId));
  }
};

// The window's one listener to main, for as long as the window is open. Every
// window's (routes/__root): a frame's own shows its comments.
export const useAppEvents = () => {
  const queryClient = useQueryClient();
  useEffect(() => watchAppEvents((event) => onAppEvent(queryClient, event)), [queryClient]);
};
