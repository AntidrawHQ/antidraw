import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import type { Result } from "neverthrow";
import { z } from "zod";
import { describePages } from "@/main/api/services/frames.service";
import { createPage, moveFramesToPage, renamePage } from "@/main/api/services/pages.service";
import { isComponentName } from "@/shared/utils/component-name";
import { pageName } from "@/shared/utils/page-name";

export const PAGES_MCP_SERVER_NAME = "canvas_pages";

// What both the chat's page tools and the outside agents' (main/mcp/tools/pages)
// take and answer. Each goes to main's own commands, as the window's changes
// do, and the window hears of it as news.
export const createPageShape = {
  name: pageName.optional().describe('What to call it. Without one it\'s the next "Page 2".'),
};
export const renamePageShape = {
  page: z.uuid().describe("The page's id"),
  name: pageName.describe("Its new name"),
};
export const RENAME_PAGE = "Rename a page: one you made, or one the user asked you to rename.";
export const moveToPageShape = {
  components: z
    .array(z.string().refine(isComponentName, "not a component's name"))
    .min(1)
    .describe('By name: the file name without .tsx (e.g. "PricingCard")'),
  page: z.uuid().describe("The page's id"),
};
export const MOVE_TO_PAGE =
  "Put components' frames on a page. A component you haven't written yet can be named too: its frame is on that page from " +
  "the start once you write the file, so to fill a new page, move the names there first, then write them. Moved frames keep " +
  "their places, or go to the right of the page's others when they'd cover one.";

export const nameThePage = async (workspaceId: string, page: string, name: string) =>
  (await renamePage(workspaceId, page, name)).map(() => ({ id: page, name }));

export const moveToPage = async (workspaceId: string, page: string, components: string[]) =>
  (await moveFramesToPage(workspaceId, page, components, { ahead: true })).map(({ missing }) => ({
    page,
    components,
    notWrittenYet: missing,
  }));

const reply = (result: Result<unknown, { message: string }>) =>
  result.match(
    (value) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] }),
    ({ message }) => ({ content: [{ type: "text" as const, text: message }], isError: true }),
  );

export const pageTools = (workspaceId: string) => [
  tool(
    "list_pages",
    "The canvas's pages, in the user's order: each with its id, name, the components whose frames are on it, and whether " +
      "the user has it open, which is where the frames of new components go.",
    {},
    async () => reply(await describePages(workspaceId)),
  ),
  tool(
    "create_page",
    "Make a new, empty page, last in the list. It doesn't take the user there, and new components still go on the open page " +
      "unless move_to_page says otherwise.",
    createPageShape,
    async ({ name }) => reply(await createPage(workspaceId, name)),
  ),
  tool("rename_page", RENAME_PAGE, renamePageShape, async ({ page, name }) =>
    reply(await nameThePage(workspaceId, page, name)),
  ),
  tool("move_to_page", MOVE_TO_PAGE, moveToPageShape, async ({ components, page }) =>
    reply(await moveToPage(workspaceId, page, components)),
  ),
];

// Tools surface to the model as `mcp__canvas_pages__<tool>`.
export const createPagesMcpServer = (workspaceId: string) =>
  createSdkMcpServer({
    name: PAGES_MCP_SERVER_NAME,
    version: "1.0.0",
    alwaysLoad: true,
    tools: pageTools(workspaceId),
  });
