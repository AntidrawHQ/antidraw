import { useEffect } from "react";
import { useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import type { AppEvent } from "@/shared/app-events";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { watchAppEvents } from "./api";
import { queryKeys } from "./query-keys";
import { requestThumbnail } from "./thumbnail";

// A load already under way may have read main before the change, so it's
// dropped for a new one. invalidateQueries alone does that only once there's
// data: a first load would go on, and its old answer would stand.
const reload = async (queryClient: QueryClient, queryKey: QueryKey) => {
  await queryClient.cancelQueries({ queryKey });
  await queryClient.invalidateQueries({ queryKey });
};

// What each piece of main's news reloads. A query nothing shows is only
// marked stale, and reloads when it's next shown.
export const onAppEvent = (queryClient: QueryClient, event: AppEvent) => {
  switch (event.type) {
    case "stream.ready": {
      void reload(queryClient, queryKeys.userComponents.all);
      const { activeWorkspaceId } = useWorkspaceStore.getState();
      if (activeWorkspaceId) requestThumbnail(activeWorkspaceId);
      return;
    }
    case "frames.changed":
      void reload(queryClient, queryKeys.userComponents.byWorkspace(event.workspaceId));
      // A component gone takes its frame without a load or a resize.
      requestThumbnail(event.workspaceId);
      return;
    case "source.changed":
      requestThumbnail(event.workspaceId);
  }
};

// The window's one listener to main, for as long as the window is open.
export const useAppEvents = () => {
  const queryClient = useQueryClient();
  useEffect(() => watchAppEvents((event) => onAppEvent(queryClient, event)), [queryClient]);
};
