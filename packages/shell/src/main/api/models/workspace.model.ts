import { sql } from "drizzle-orm";
import { text, integer, sqliteTable } from "drizzle-orm/sqlite-core";
import { relations } from "drizzle-orm";
import { conversations } from "./chat.model";
import { uiPreferences } from "./preference.model";
import { frameLayouts } from "./frame-layout.model";

export const workspaces = sqliteTable("workspaces", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdBy: text("created_by"), // For future teams feature
  // The cloud site this workspace publishes to (@antidraw/server), once it has.
  siteId: text("site_id"),
  siteUrl: text("site_url"),
  // When it last went live.
  publishedAt: integer("published_at", { mode: "timestamp_ms" }),
  // The published site this workspace was forked from, and which of its
  // versions (main/services/fork.ts). Not its own site: publishing it makes one.
  forkedFromSiteId: text("forked_from_site_id"),
  forkedFromVersion: integer("forked_from_version"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const workspacesRelations = relations(workspaces, ({ many }) => ({
  conversations: many(conversations),
  uiPreferences: many(uiPreferences),
  frameLayouts: many(frameLayouts),
}));

// Type exports
export type Workspace = typeof workspaces.$inferSelect;
export type NewWorkspace = typeof workspaces.$inferInsert;
