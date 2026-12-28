export const queryKeys = {
  workspaces: {
    all: ["workspaces"] as const,
    detail: (id: string | null) => ["workspace", id] as const,
    // A capture is a new version, so a new key.
    thumbnail: (id: string, version: number | null) =>
      ["workspace-thumbnail", id, version] as const,
  },
  devServer: {
    status: (workspaceId: string | null) => ["devServer", workspaceId] as const,
  },
  conversations: {
    detail: (id: string | null) => ["conversation", id] as const,
    byWorkspace: (workspaceId: string | null) =>
      ["workspace-conversations", workspaceId] as const,
    livePartial: (id: string | null) =>
      ["conversation", id, "live-partial"] as const,
    // Renderer-only: userMessageIds sent mid-turn, not yet acked by the CLI.
    queuedMessageIds: (id: string | null) =>
      ["conversation", id, "queued-message-ids"] as const,
    // Renderer-only: how each send from this window went out, by
    // userMessageId — "queue" if made mid-turn, "direct" if not. See
    // useSendIntents.
    sendIntents: (id: string | null) =>
      ["conversation", id, "send-intents"] as const,
    // Renderer-only: tool_use ids of the questions the CLI is blocked on.
    pendingQuestionIds: (id: string | null) =>
      ["conversation", id, "pending-question-ids"] as const,
    // userMessageIds the CLI never received, as the backend computes them.
    failedMessageIds: (id: string | null) =>
      ["conversation", id, "failed-message-ids"] as const,
  },
  userComponents: {
    all: ["userComponents"] as const,
    sources: (workspaceId: string) =>
      ["userComponents", "source", workspaceId] as const,
    source: (workspaceId: string, componentName: string) =>
      ["userComponents", "source", workspaceId, componentName] as const,
  },
  preferences: {
    byKey: (key: string) => ["preferences", key] as const,
  },
  models: {
    catalog: ["model-catalog"] as const,
  },
  account: ["account"] as const,
  features: ["features"] as const,
  published: {
    // What the account has published.
    sites: ["published-sites"] as const,
    // A site's canvas.json. A publish is a new version, so a new key.
    canvas: (siteId: string, version: number) => ["published-canvas", siteId, version] as const,
  },
  frames: {
    all: ["frames"] as const,
    byWorkspace: (workspaceId: string | null) =>
      ["frames", workspaceId] as const,
  },
  pages: {
    all: ["pages"] as const,
    byWorkspace: (workspaceId: string | null) =>
      ["pages", workspaceId] as const,
  },
  comments: {
    all: ["comments"] as const,
    byWorkspace: (workspaceId: string | null) =>
      ["comments", workspaceId] as const,
  },
  edits: {
    all: ["edits"] as const,
    byWorkspace: (workspaceId: string | null) =>
      ["edits", workspaceId] as const,
  },
  update: {
    status: ["update", "status"] as const,
  },
  mcpSetup: ["mcp-setup"] as const,
} as const;
