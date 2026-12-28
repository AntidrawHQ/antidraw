// What main tells its window over the one event stream (GET /api/events).
// News only: each says what may have changed, never what it is now, and the
// window reloads that from main. So one that's missed or repeated does no
// harm. All but `ready` name their workspace.
export type AppEvent =
  // Sent on every connect: anything may have changed meanwhile.
  | { type: "ready" }
  // A frame came or went.
  | { type: "frames"; workspaceId: string }
  // A file under a workspace's src was edited. Its frames show that
  // themselves, by HMR.
  | { type: "source"; workspaceId: string };
