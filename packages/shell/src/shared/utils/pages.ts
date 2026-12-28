import { z } from "zod";

// The page a workspace is open on: the one picked, or, with none picked or
// that one deleted, the first. The window's rule, and main's for a frame that
// comes with no word of its page.
export const openPageOf = <P extends { id: string }>(pages: P[], picked: string | undefined): P =>
  pages.find((p) => p.id === picked) ?? pages[0]!;

export const pageName = z.string().trim().min(1).max(100);
