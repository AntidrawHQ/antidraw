import { useCallback, useEffect } from "react";
import { queryOptions, useQuery, useQueryClient, skipToken, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { queryKeys } from "./query-keys";
import type { FrameLayout } from "@/renderer/canvas/Canvas";
import { FLOAT, floatShadow } from "@/renderer/comments/pieces";
import { getFrameLayouts, placeFrames as savePlaces, type FrameLayoutData } from "./api";

// Where a workspace's frames are, kept by main and read from there. A change
// lands in the cache at once, so the canvas has it whenever it's next up, and
// is saved once the changes pause. Here rather than in the canvas, so a
// canvas that goes (another workspace opened) takes no save with it.

export const frameLayoutsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: queryKeys.frameLayouts.byWorkspace(workspaceId),
    queryFn: async () => {
      // Read around a save, main's answer may be from before it.
      const before = unsavedPlaces(workspaceId);
      const result = await getFrameLayouts(workspaceId);
      if (result.isErr()) {
        throw new Error(result.error.message);
      }
      return putPlaces(workspaceId, result.value, [...before, ...unsavedPlaces(workspaceId)]);
    },
  });

export const useFrameLayouts = (workspaceId: string | null) =>
  useQuery({
    ...(workspaceId
      ? frameLayoutsQuery(workspaceId)
      : { queryKey: queryKeys.frameLayouts.byWorkspace(null), queryFn: skipToken }),
    // The canvas knows where its own frames are, and changes this at each
    // step of a drag: it reads it as it renders, and isn't rendered for it.
    notifyOnChangeProps: ["isPending"],
  });

// A frame's layout as the cache holds it: the workspace's, its size flags
// spelled out (the canvas leaves a false one out).
export const layoutData = (workspaceId: string, layout: FrameLayout): FrameLayoutData => ({
  ...layout,
  workspaceId,
  sized: layout.sized ?? false,
  autoHeight: layout.autoHeight ?? false,
});

// The list with these frames' places as given: a frame given twice, the later.
const putPlaces = (workspaceId: string, list: FrameLayoutData[], places: FrameLayout[]) => {
  const byName = new Map(list.map((l) => [l.componentName, l]));
  for (const place of places) byName.set(place.componentName, layoutData(workspaceId, place));
  return [...byName.values()];
};

/* ── Saving ────────────────────────────────────────────────────────────── */

const SAVE_AFTER_MS = 500;
const FAILED_TOAST = "places-not-saved";

type Places = Map<string, FrameLayout>;
// Per workspace: the places to save, and those on their way to main.
type Unsaved = { waiting: Places; sending: Places; timer?: ReturnType<typeof setTimeout> };
const unsaved = new Map<string, Unsaved>();

const unsavedPlaces = (workspaceId: string) => {
  const u = unsaved.get(workspaceId);
  return u ? [...new Map([...u.sending, ...u.waiting]).values()] : [];
};

// One save at a time, so an earlier one can't land last.
const save = async (workspaceId: string) => {
  const u = unsaved.get(workspaceId);
  if (!u || u.sending.size > 0) return;
  clearTimeout(u.timer);
  u.timer = undefined;
  u.sending = u.waiting;
  u.waiting = new Map();
  const result = await savePlaces(workspaceId, [...u.sending.values()]);

  // A workspace deleted since has no frames to place.
  if (result.isErr() && result.error.status !== 404) {
    // Kept, for the next change's save or the toast's, less what moved since.
    u.waiting = new Map([...u.sending, ...u.waiting]);
    u.sending = new Map();
    sayNotSaved();
    return;
  }
  u.sending = new Map();
  // What moved meanwhile: its timer's to save, or this if that's been.
  if (u.waiting.size === 0) unsaved.delete(workspaceId);
  else if (!u.timer) void save(workspaceId);
  if (unsaved.size === 0) toast.dismiss(FAILED_TOAST);
};

const sayNotSaved = () =>
  toast("Couldn't save where your frames are", {
    id: FAILED_TOAST,
    duration: Infinity,
    className: `${FLOAT} flex items-center gap-3 px-3 py-2 text-[13px] text-(--ad-text-2)`,
    classNames: { actionButton: "cursor-pointer font-medium text-(--ad-text-0)" },
    style: floatShadow,
    action: {
      label: "Try again",
      onClick: (event) => {
        // Not closed by the click, but by the save, once it's worked.
        event.preventDefault();
        for (const id of unsaved.keys()) void save(id);
      },
    },
  });

export const placeFrames = (queryClient: QueryClient, workspaceId: string, places: FrameLayout[]) => {
  const queryKey = queryKeys.frameLayouts.byWorkspace(workspaceId);
  const list = queryClient.getQueryData<FrameLayoutData[]>(queryKey);
  // Not read yet: these are put in it as it is.
  if (list) {
    // A read on its way would bring back where they were.
    void queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<FrameLayoutData[]>(queryKey, putPlaces(workspaceId, list, places));
  }

  let u = unsaved.get(workspaceId);
  if (!u) unsaved.set(workspaceId, (u = { waiting: new Map(), sending: new Map() }));
  for (const place of places) u.waiting.set(place.componentName, place);
  clearTimeout(u.timer);
  const mine = u;
  u.timer = setTimeout(() => {
    mine.timer = undefined;
    void save(workspaceId);
  }, SAVE_AFTER_MS);
};

// For the canvas's onLayoutsChange.
export const usePlaceFrames = (workspaceId: string) => {
  const queryClient = useQueryClient();
  return useCallback(
    (places: FrameLayout[]) => placeFrames(queryClient, workspaceId, places),
    [queryClient, workspaceId],
  );
};

// The window closing, or reloading, saves what's waiting first. Main is asked
// in a way that holds the window until it has: a request would go with it.
export const savePlacesNow = () => {
  for (const id of unsaved.keys()) window.electronAPI.placeFramesNow(id, unsavedPlaces(id));
};

export const useSavePlacesOnClose = () =>
  useEffect(() => {
    window.addEventListener("beforeunload", savePlacesNow);
    return () => window.removeEventListener("beforeunload", savePlacesNow);
  }, []);
