import { useCallback, useEffect } from "react";
import { queryOptions, useMutation, useQuery, useQueryClient, skipToken, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { queryKeys } from "./query-keys";
import type { FrameLayout } from "@/renderer/canvas/Canvas";
import type { Frame, NewFrame } from "@/main/api";
import { FLOAT, floatShadow } from "@/renderer/comments/pieces";
import { track } from "./analytics";
import { createFrames as writeFrames, deleteFrames as trashFrames, listFrames, moveFramesToPage, placeFrames as savePlaces } from "./api";
import { unwrap } from "./unwrap";

// A workspace's frames and where each is, kept by main and read from there as
// one list. The window's own changes land in the cache at once. A move is
// saved once the moves pause: here rather than in the canvas, so a canvas that
// goes (another workspace opened) takes no save with it.

export const framesQuery = (workspaceId: string | null) =>
  queryOptions({
    queryKey: queryKeys.frames.byWorkspace(workspaceId),
    queryFn: workspaceId ? () => readFrames(workspaceId) : skipToken,
  });

const readFrames = async (workspaceId: string) => {
  // Main's answer may be from before a move that isn't saved yet, or that is
  // made or saved while it's on its way.
  const moved: Places = placesByName(unsavedPlaces(workspaceId));
  const underWay = reads.get(workspaceId) ?? new Set();
  reads.set(workspaceId, underWay.add(moved));
  const result = await listFrames(workspaceId);
  underWay.delete(moved);
  if (result.isErr()) {
    throw new Error(result.error.message);
  }
  return putPlaces(result.value, moved);
};

// The frames by name, and the page each is on. A move on the canvas changes
// the list and not this, so nothing that reads it is rendered for a drag.
const namesOf = (frames: Frame[]) => frames.map(({ name, page }) => ({ name, page }));
export const useFrameNames = (workspaceId: string | null) =>
  useQuery({ ...framesQuery(workspaceId), select: namesOf });

const layoutsOf = (frames: Frame[]) => frames.flatMap(({ layout }) => layout ?? []);
export const useFrameLayouts = (workspaceId: string | null) =>
  useQuery({
    ...framesQuery(workspaceId),
    select: layoutsOf,
    // The canvas knows where its own frames are, and changes this at each
    // step of a drag: it reads it as it renders, and isn't rendered for it.
    notifyOnChangeProps: ["isPending"],
  });

// The list with these frames where they're given, but for one that's on
// another page by now: main doesn't take that place either.
const putPlaces = (frames: Frame[], places: Places): Frame[] =>
  frames.map((f) => {
    const place = places.get(f.name);
    if (place?.page !== f.page) return f;
    const { page: _, ...layout } = place;
    return { ...f, layout };
  });

/* ── Saving ────────────────────────────────────────────────────────────── */

const SAVE_AFTER_MS = 500;
const FAILED_TOAST = "places-not-saved";

// Where a frame was put, and on which page.
type Place = FrameLayout & { page: string };
type Places = Map<string, Place>;
// Per workspace: the places to save, those on their way to main, and the
// request main has yet to answer: a save, or new frames.
type Unsaved = { waiting: Places; sending: Places; writing?: Promise<unknown>; timer?: ReturnType<typeof setTimeout> };
const unsaved = new Map<string, Unsaved>();
const unsavedIn = (workspaceId: string) => {
  let u = unsaved.get(workspaceId);
  if (!u) unsaved.set(workspaceId, (u = { waiting: new Map(), sending: new Map() }));
  return u;
};
// Per workspace, for each read of the list under way: what has moved since
// before it began.
const reads = new Map<string, Set<Places>>();

const placesByName = (places: Place[]): Places => new Map(places.map((l) => [l.componentName, l]));

const unsavedPlaces = (workspaceId: string) => {
  const u = unsaved.get(workspaceId);
  return u ? [...new Map([...u.sending, ...u.waiting]).values()] : [];
};

// One request at a time, so an earlier one can't land last.
const save = async (workspaceId: string) => {
  const u = unsaved.get(workspaceId);
  if (!u || u.writing || doneSaving(workspaceId)) return;
  clearTimeout(u.timer);
  u.timer = undefined;
  u.sending = u.waiting;
  u.waiting = new Map();
  const saving = savePlaces(workspaceId, [...u.sending.values()]);
  u.writing = saving;
  const result = await saving;
  u.writing = undefined;

  // A workspace deleted since has no frames to place.
  if (result.isErr() && result.error.status !== 404) {
    // Kept, for the next change's save or the toast's, less what moved since.
    u.waiting = new Map([...u.sending, ...u.waiting]);
    u.sending = new Map();
    sayNotSaved();
    return;
  }
  u.sending = new Map();
  saveRest(workspaceId);
};

// What moved during a request: its timer's to save, or this if that's been.
const saveRest = (workspaceId: string) => {
  if (!doneSaving(workspaceId) && !unsavedIn(workspaceId).timer) void save(workspaceId);
};

// Lets go of a workspace with nothing left to save: whether it had.
const doneSaving = (workspaceId: string) => {
  const u = unsaved.get(workspaceId);
  if (u && (u.writing || u.waiting.size > 0)) return false;
  clearTimeout(u?.timer);
  unsaved.delete(workspaceId);
  if (unsaved.size === 0) toast.dismiss(FAILED_TOAST);
  return true;
};

const sayNotSaved = () =>
  toast("Couldn't save where your frames are", {
    id: FAILED_TOAST,
    duration: Infinity,
    className: `${FLOAT} flex items-center gap-3 px-3 py-2 text-[13px] text-(--ad-text-2)`,
    classNames: { actionButton: "cursor-pointer font-medium text-(--ad-text-0)" },
    style: floatShadow,
    action: { label: "Try again", onClick: () => [...unsaved.keys()].forEach((id) => void save(id)) },
  });

export const placeFrames = (queryClient: QueryClient, workspaceId: string, page: string, layouts: FrameLayout[]) => {
  const u = unsavedIn(workspaceId);
  for (const layout of layouts) {
    const place = { ...layout, page };
    u.waiting.set(place.componentName, place);
    for (const moved of reads.get(workspaceId) ?? []) moved.set(place.componentName, place);
  }
  const { waiting } = u;
  queryClient.setQueryData(framesQuery(workspaceId).queryKey, (frames) => frames && putPlaces(frames, waiting));

  clearTimeout(u.timer);
  u.timer = setTimeout(() => {
    u.timer = undefined;
    void save(workspaceId);
  }, SAVE_AFTER_MS);
};

// For a page's canvas, its onLayoutsChange.
export const usePlaceFrames = (workspaceId: string, page: string) => {
  const queryClient = useQueryClient();
  return useCallback(
    (layouts: FrameLayout[]) => placeFrames(queryClient, workspaceId, page, layouts),
    [queryClient, workspaceId, page],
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

/* ── Frames made and deleted ───────────────────────────────────────────── */

// The list as a change made here leaves it, at once, and then as main has it.
// A read begun before the change would bring the list back as it was.
const setFrames = async (queryClient: QueryClient, workspaceId: string, change: (frames: Frame[]) => Frame[]) => {
  const { queryKey } = framesQuery(workspaceId);
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, (frames) => frames && change(frames));
  void queryClient.invalidateQueries({ queryKey });
};

// New frames on a page, each where it's given: all of them or none.
export const createFrames = async (queryClient: QueryClient, workspaceId: string, page: string, frames: NewFrame[]) => {
  let u = unsavedIn(workspaceId);
  while (u.writing) {
    await u.writing;
    u = unsavedIn(workspaceId);
  }
  const before = new Map(u.waiting);
  const writing = writeFrames(workspaceId, frames, page);
  u.writing = writing;
  const result = await writing;
  u.writing = undefined;
  // The last move of a deleted frame, still to be saved, isn't the new one's
  // of its name.
  if (result.isOk()) {
    for (const { name } of frames) if (u.waiting.get(name) === before.get(name)) u.waiting.delete(name);
  }
  saveRest(workspaceId);
  if (result.isErr()) return result;

  const made = new Map(result.value.map((f) => [f.name, f]));
  await setFrames(queryClient, workspaceId, (list) => {
    // There already, if main's news of them came first, or if the news that
    // the last one of its name was deleted, on any page, hasn't come yet.
    const others = list.filter((f) => !made.has(f.name));
    return putPlaces([...others, ...made.values()], placesByName(unsavedPlaces(workspaceId)));
  });
  return result;
};

// Frames to the trash. Main keeps their places, and any still to be saved are.
export const deleteFrames = async (
  queryClient: QueryClient,
  workspaceId: string,
  names: string[],
  expected?: { name: string; source: string }[],
) => {
  const result = await trashFrames(workspaceId, names, expected);
  if (result.isOk()) {
    const { deleted, missing = [] } = result.value;
    const gone = new Set([...deleted.map((d) => d.name), ...missing]);
    if (gone.size > 0) await setFrames(queryClient, workspaceId, (list) => list.filter((f) => !gone.has(f.name)));
  }
  return result;
};

/* ── To another page ───────────────────────────────────────────────────── */

type FramesMove = { page: string; names: string[] };

export const moveFrames = async (workspaceId: string, { page, names }: FramesMove) => {
  // Where they were just put, first: main takes no place on a page a frame
  // has left.
  while (unsaved.get(workspaceId)?.writing) await unsaved.get(workspaceId)?.writing;
  await save(workspaceId);
  return unwrap(moveFramesToPage(workspaceId, page, names));
};

// Main finds them room there, so the list isn't changed before it has: a
// frame drawn on the page is drawn where the list first has it.
export const useMoveFrames = (workspaceId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (move: FramesMove) => moveFrames(workspaceId, move),
    onError: (error) => void toast(error.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: framesQuery(workspaceId).queryKey }),
    onSuccess: (_, { names }) => track("pages_edited", { action: "move_frames", count: names.length }),
  });
};
