import { create } from "zustand";

// Which page each workspace is open on, by workspace: the window's own, gone
// with it. Main is told (lib/outside-agent), for the frames that turn up. The
// pages themselves are main's (lib/page-ops). One that was never
// picked, or that has been deleted, is its first page.

type PagesStore = {
  picked: Record<string, string>;
  openPage: (workspaceId: string, page: string) => void;
};

export const usePagesStore = create<PagesStore>((set) => ({
  picked: {},
  openPage: (workspaceId, page) => set((s) => ({ picked: { ...s.picked, [workspaceId]: page } })),
}));
