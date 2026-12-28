import { sql } from "drizzle-orm";
import { text, integer, sqliteTable, primaryKey, index } from "drizzle-orm/sqlite-core";
import { relations } from "drizzle-orm";
import { workspaces } from "./workspace.model";

// A workspace's pages: each a canvas of its own, in the order the user has
// them. Every workspace has one at least (pages.service).
export const pages = sqliteTable(
  "pages",
  {
    // A UUID, so it's the same page in any database its workspace is in.
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    // No two of a workspace's are the same (createPage): one is the oldest.
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [index("pages_workspace_idx").on(table.workspaceId)],
);

// The page each frame is on. A frame that isn't here is on its workspace's
// oldest page: one from before there were pages. (One an agent just wrote is
// put on a page as it's first read, or before: frames.service.)
// Not a column of frame_layouts: a frame is on a page before the canvas has
// put it anywhere.
export const framePages = sqliteTable(
  "frame_pages",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    componentName: text("component_name").notNull(),
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.componentName] }),
    index("frame_pages_page_idx").on(table.pageId),
  ],
);

export const pagesRelations = relations(pages, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [pages.workspaceId],
    references: [workspaces.id],
  }),
}));
