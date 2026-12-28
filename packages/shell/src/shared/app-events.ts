// What main tells its window over the one event stream (GET /api/events).
// News only: each says what may have changed, never what it is now, and the
// window reloads that from main. So one that's missed or repeated does no
// harm.
//
// Named thing.happened: what changed, in the past tense (a command, which can
// be refused, starts with its verb: createFrames). `changed` when all there
// is to do is reload it; a verb of its own only when the window does something
// else about it. Which one it was goes in a field, never in the name.
export type AppEvent =
  // Sent on every connect: anything may have changed meanwhile.
  | { type: "stream.ready" }
  // A frame came or went, or is on another page.
  | { type: "frames.changed"; workspaceId: string }
  // The pages: one made, renamed, moved in the list or deleted.
  | { type: "pages.changed"; workspaceId: string }
  // A file under a workspace's src was edited, or one that isn't a frame came
  // or went. The frames show that themselves, by HMR.
  | { type: "source.changed"; workspaceId: string }
  // The comments, by the user or Claude, or a comment chat's phase.
  | { type: "comments.changed"; workspaceId: string }
  // The design edits: one made or undone, an Apply, or a set let go.
  | { type: "edits.changed"; workspaceId: string };
