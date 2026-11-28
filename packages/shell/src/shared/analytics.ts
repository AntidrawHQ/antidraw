// Product analytics, content-free: event names, and properties that are
// counts, enums, ids and durations. Never a prompt, a comment's text, a
// workspace's or component's name, or a file path.

// What a renderer may report (preload's `track`). Main checks each event
// against this list; main's own events need no list.
export const RENDERER_EVENTS = [
  "welcome_viewed",
  "onboarding_started",
  "onboarding_two_ways_continued",
  "mcp_setup_viewed",
  "mcp_manual_steps_opened",
  "mcp_agent_added",
  "mcp_install_link_opened",
  "mcp_setup_copied",
  "workspace_switched",
  "frame_code_viewed",
  "frame_copied",
  "frame_opened_in_window",
  "frame_refreshed",
  "canvas_frames_edited",
  "canvas_tool_selected",
  "element_tagged",
  "panel_toggled",
  "side_panel_tab_selected",
  "right_panel_tab_selected",
  "comments_sent",
  "design_edits_sent",
  "design_edit_undone",
  "design_edits_reset",
  "frame_size_set",
  "canvas_find_opened",
  "canvas_find_went_to",
  "dashboard_viewed",
  "dashboard_section_selected",
  "dashboard_sorted",
  "dashboard_view_changed",
  "dashboard_searched",
  "tab_closed",
  "published_site_opened",
  "published_site_link_copied",
  "site_fork_clicked",
  "site_fork_cancel_clicked",
  "cloud_sign_in_clicked",
  "publish_clicked",
  "publish_link_copied",
  "publish_retried",
  "publish_ask_agent_clicked",
  "update_restart_clicked",
  "update_dismissed",
] as const;

export type RendererEvent = (typeof RENDERER_EVENTS)[number];

export type AnalyticsProperties = Record<string, string | number | boolean | null | string[]>;

export const isRendererEvent = (event: unknown): event is RendererEvent =>
  typeof event === "string" && (RENDERER_EVENTS as readonly string[]).includes(event);

// Flat primitives (and lists of strings) only: anything else from a renderer
// is dropped rather than sent.
export const toAnalyticsProperties = (value: unknown): AnalyticsProperties => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const properties: AnalyticsProperties = {};
  for (const [key, v] of Object.entries(value)) {
    if (v === null || typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)))
      properties[key] = v;
    else if (Array.isArray(v) && v.every((x) => typeof x === "string")) properties[key] = v;
  }
  return properties;
};
