import type { ToolRegistry } from "./index";
import type { ToolDeps } from "../types";
import { createPageShape, MOVE_TO_PAGE, moveToPageShape, RENAME_PAGE, renamePageShape } from "@/main/api/tools/pages";
import { fail, reply, resolveWorkspace, workspaceIdArg } from "./shared";

// The canvas's pages: get_active_workspace lists them. The user's view stays
// where it is.

export const registerPageTools = (server: ToolRegistry, deps: ToolDeps) => {
  const { host } = deps;

  server.registerTool(
    "create_page",
    {
      description:
        "Make a new, empty page on the canvas, last in the list. It doesn't take the user there: a new component's frame " +
        "still goes on the page they have open, unless move_to_page says otherwise.",
      inputSchema: { ...createPageShape, workspaceId: workspaceIdArg },
    },
    async ({ name, workspaceId }) => {
      const ws = await resolveWorkspace(deps, workspaceId);
      return ws.isErr() ? fail(ws.error) : reply((await host.createPage(ws.value.id, name)).mapErr((e) => e.message));
    },
  );

  server.registerTool(
    "rename_page",
    {
      description: RENAME_PAGE,
      inputSchema: { ...renamePageShape, workspaceId: workspaceIdArg },
    },
    async ({ page, name, workspaceId }) => {
      const ws = await resolveWorkspace(deps, workspaceId);
      return ws.isErr() ? fail(ws.error) : reply((await host.renamePage(ws.value.id, page, name)).mapErr((e) => e.message));
    },
  );

  server.registerTool(
    "move_to_page",
    {
      description: MOVE_TO_PAGE,
      inputSchema: { ...moveToPageShape, workspaceId: workspaceIdArg },
    },
    async ({ components, page, workspaceId }) => {
      const ws = await resolveWorkspace(deps, workspaceId);
      return ws.isErr() ? fail(ws.error) : reply((await host.moveToPage(ws.value.id, page, components)).mapErr((e) => e.message));
    },
  );
};
