import { useQuery, skipToken, keepPreviousData } from "@tanstack/react-query";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { queryKeys } from "@/renderer/lib/query-keys";
import { getComponentSource } from "@/renderer/lib/api";

export const useComponentSource = (componentName: string | null) => {
  const workspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);

  return useQuery({
    queryKey: queryKeys.userComponents.source(workspaceId!, componentName!),
    placeholderData: keepPreviousData,
    // A file that can't be read is read again when it changes (lib/app-events).
    retry: false,
    queryFn:
      workspaceId && componentName
        ? async () => {
            const result = await getComponentSource(workspaceId, componentName);

            if (result.isErr()) {
              throw new Error(result.error.message);
            }

            return result.value;
          }
        : skipToken,
  });
};
