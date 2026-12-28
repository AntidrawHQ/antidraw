// A workspace's reads, new frames and moves, and all its pages' changes, one
// after the other as they came: no read finds a new frame's file without its
// place, a move sent before a frame was made can't land on it after, and a page
// can't be deleted as a frame is put on it.
const turns = new Map<string, Promise<unknown>>();
export const inTurn = <T>(workspaceId: string, work: () => Promise<T>): Promise<T> => {
  const mine = (turns.get(workspaceId) ?? Promise.resolve()).then(work);
  const over = mine
    .catch(() => {})
    .then(() => {
      if (turns.get(workspaceId) === over) turns.delete(workspaceId);
    });
  turns.set(workspaceId, over);
  return mine;
};
