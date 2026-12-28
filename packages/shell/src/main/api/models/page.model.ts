import { text, integer, sqliteTable, primaryKey, index } from "drizzle-orm/sqlite-core";
import { relations } from "drizzle-orm";
import { workspaces } from "./workspace.model";

// A workspace's pages: each a canvas of its own, in the order the user has
// them. Every workspace has one at least (pages.service).
export const pages = sqliteTable(
  "pages",
  {
    // An integer, so Claude reads and names it as "4", not a UUID. Never one
    // used before, so the lowest is the oldest page.
    id: integer("id").primaryKey({ autoIncrement: true }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [index("pages_workspace_idx").on(table.workspaceId)],
);

// The page each frame is on. A frame that isn't here is on its workspace's
// oldest page: one from before there were pages, or one an agent just wrote.
// Not a column of frame_layouts: a frame is on a page before the canvas has
// put it anywhere.
export const framePages = sqliteTable(
  "frame_pages",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    componentName: text("component_name").notNull(),
    pageId: integer("page_id")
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
