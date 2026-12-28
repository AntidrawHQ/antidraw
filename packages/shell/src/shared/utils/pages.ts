// The page a workspace is open on: the one picked, or, with none picked or
// that one deleted, the first. The window's rule, main's for a frame that
// comes with no word of its page, and the share page's.
export const openPageOf = <P extends { id: string }>(pages: P[], picked: string | null | undefined): P =>
  pages.find((p) => p.id === picked) ?? pages[0]!;
