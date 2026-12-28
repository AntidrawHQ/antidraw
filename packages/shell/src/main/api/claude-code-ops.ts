import { createRequire } from "node:module";
import path from "node:path";
import type { UUID } from "node:crypto";
import type {
  CanUseTool,
  EffortLevel,
  HookInput,
  ModelInfo,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { query } from "@anthropic-ai/claude-agent-sdk";

export type { EffortLevel, ModelInfo };
import { ok, err, type Result } from "neverthrow";
import { z } from "zod/v3";
import { zodToJsonSchema } from "zod-to-json-schema";
import { getWorkspaceSourcePath } from "@/main/api/init";
import {
  COMMENTS_MCP_SERVER_NAME,
  DEV_SERVER_MCP_SERVER_NAME,
  PAGES_MCP_SERVER_NAME,
  createChangesMcpServer,
  createCommentsMcpServer,
  createDevServerMcpServer,
  createPagesMcpServer,
} from "@/main/api/tools";
import {
  CHANGES_MCP_SERVER_NAME,
  REPORT_CHANGES_TOOL,
} from "@/shared/utils/changed-components";
import type { ImageAttachment } from "@/shared/utils/message";
import { createUserSDKMessage } from "@/shared/utils/message";

// The SDK auto-resolves the bundled `claude` binary via require.resolve, which
// in a packaged Electron app returns a path traversing `app.asar`. asar is a
// regular file on disk; child_process.spawn is a raw syscall that doesn't go
// through Electron's asar layer, so the kernel returns ENOTDIR. Resolve once
// and rewrite to the .unpacked sibling directory where the binary actually
// lives. In dev (no asar in the path), the replace is a no-op.
export const claudeCodeExecutablePath = ((): string | undefined => {
  const requireFromHere = createRequire(import.meta.url);
  const { platform, arch } = process;
  const ext = platform === "win32" ? ".exe" : "";
  const candidates =
    platform === "linux"
      ? [
          `@anthropic-ai/claude-agent-sdk-linux-${arch}-musl/claude${ext}`,
          `@anthropic-ai/claude-agent-sdk-linux-${arch}/claude${ext}`,
        ]
      : [`@anthropic-ai/claude-agent-sdk-${platform}-${arch}/claude${ext}`];

  const sep = path.sep;
  for (const spec of candidates) {
    try {
      const resolved = requireFromHere.resolve(spec);
      return resolved.replace(
        `${sep}app.asar${sep}`,
        `${sep}app.asar.unpacked${sep}`,
      );
    } catch {
      // try next candidate
    }
  }
  return undefined;
})();

export type PromptPushOptions = {
  // Stamped onto the SDKUserMessage as its uuid. With --replay-user-messages
  // the CLI echoes it back (isReplay: true) when the message is folded into
  // a turn — that echo is the acceptance ack the queueing UX correlates on,
  // so callers pass the frontend's userMessageId here.
  uuid?: UUID;
  images?: ImageAttachment[];
};

// STREAM_CLOSED: end() has run. ENQUEUE_FAILED: the SDK errored the
// underlying controller. Either way the message never reaches the CLI, so it
// will never be acked — the caller must stop tracking it as queued.
export type PushError = "STREAM_CLOSED" | "ENQUEUE_FAILED";

export type PromptStream = {
  prompt: AsyncIterable<SDKUserMessage>;
  push: (
    message: string,
    options?: PromptPushOptions
  ) => Result<void, PushError>;
  end: () => void;
};

export const buildPrompt = (
  message: string,
  options?: PromptPushOptions
): PromptStream => {
  let closed = false;
  let controller!: ReadableStreamDefaultController<SDKUserMessage>;
  const prompt = new ReadableStream<SDKUserMessage>({
    start: (c) => (controller = c),
  });

  // Reports failure instead of swallowing it: a push that does not reach the
  // CLI is never acked, so a silent no-op would leave the message marked
  // queued forever.
  const push = (
    text: string,
    opts?: PromptPushOptions
  ): Result<void, PushError> => {
    if (closed) return err("STREAM_CLOSED" as const);
    try {
      controller.enqueue(
        createUserSDKMessage({
          text,
          uuid: opts?.uuid ?? crypto.randomUUID(),
          images: opts?.images,
        })
      );
      return ok(undefined);
    } catch (e) {
      console.error("Failed to enqueue prompt:", e);
      return err("ENQUEUE_FAILED" as const);
    }
  };

  // Cannot fail: the stream was created two lines up and is not closed.
  push(message, options);

  return {
    prompt,
    push,
    end: () => {
      if (closed) return;
      closed = true;
      controller.close();
    },
  };
};

const titleGenerationSchema = z.object({
  title: z
    .string()
    .describe("3-6 word title in sentence case, captures the main task"),
  summary: z
    .string()
    .describe("1 sentence, max 100 chars, written from user's perspective (e.g. 'Creating a landing page for...' not 'User wants to create...')"),
});

export type TitleGenerationResult = z.infer<typeof titleGenerationSchema>;

export const generateTitle = async (firstMessage: string) => {
  try {
    const prompt = `Generate a title and summary for this coding conversation.

User's first message:
<message>${firstMessage}</message>`;

    const stream = query({
      prompt,
      options: {
        pathToClaudeCodeExecutable: claudeCodeExecutablePath,
        persistSession: false,
        permissionMode: "bypassPermissions",
        outputFormat: {
          type: "json_schema",
          schema: zodToJsonSchema(titleGenerationSchema),
        },
      },
    });

    for await (const message of stream) {
      if (
        message.type === "result" &&
        message.subtype === "success" &&
        message.structured_output
      ) {
        const parsed = titleGenerationSchema.safeParse(message.structured_output);
        if (parsed.success) {
          return ok(parsed.data);
        }
        return err("INVALID_RESPONSE" as const);
      }
    }

    return err("NO_RESULT" as const);
  } catch (e) {
    console.error("Failed to generate title:", e);
    return err("GENERATION_FAILED" as const);
  }
};

// The CLI's model catalog, fetched once per session. supportedModels()
// resolves from the initialize handshake — the throwaway query below never
// starts a turn (its prompt stream never yields) and is aborted the moment
// the handshake lands, so this costs one short-lived CLI spawn and zero
// tokens. Cached for the process lifetime: the catalog is pinned to the
// bundled CLI binary, which can only change across an app update/restart.
let modelCatalog: Promise<ModelInfo[]> | null = null;

export const getSupportedModels = (): Promise<ModelInfo[]> => {
  if (modelCatalog) return modelCatalog;
  const fetching = (async () => {
    const abortController = new AbortController();
    const never = (async function* (): AsyncGenerator<SDKUserMessage> {
      await new Promise(() => {});
    })();
    const q = query({
      prompt: never,
      options: {
        pathToClaudeCodeExecutable: claudeCodeExecutablePath,
        persistSession: false,
        abortController,
      },
    });
    try {
      return await q.supportedModels();
    } finally {
      abortController.abort();
    }
  })();
  modelCatalog = fetching;
  // A failed spawn must not poison the session cache — let the next request
  // retry. (The renderer falls back to its placeholder catalog meanwhile.)
  fetching.catch(() => {
    if (modelCatalog === fetching) modelCatalog = null;
  });
  return fetching;
};

export const sendMessage = (params: {
  // message: string;
  promptStream: PromptStream;
  workspaceId: string;
  // What its tools act for: complete_comment marks only this chat's comments.
  conversationId: string;
  claudeCodeSessionID?: string;
  model?: string;
  effort?: EffortLevel;
  /**
   * Echo of the ACTUAL effort the CLI ran the turn with (after any silent
   * downgrade for the selected model). Fired from a Stop hook; main-thread
   * turns only — subagent hook invocations are filtered out. Nothing
   * persists or displays this today: it is kept wired as the signal for
   * future product feedback when the CLI deviates from the user's
   * selection.
   */
  onEffortLevel?: (level: string) => void;
  /**
   * Answers the CLI's permission asks. Under bypassPermissions the only asks
   * that reach it are ones the CLI forces past the bypass — AskUserQuestion
   * among them, since it requires user interaction. Injected rather than
   * built here so this module stays free of the conversation store.
   *
   * The SDK warns CLAUDE_SDK_CAN_USE_TOOL_SHADOWED for this pairing ("will
   * not be invoked"). That is true of ordinary tools and not of these: the
   * AskUserQuestion e2e test drives a real question through it.
   */
  canUseTool?: CanUseTool;
}) => {
  try {
    const {
      promptStream,
      workspaceId,
      conversationId,
      claudeCodeSessionID,
      model,
      effort,
      onEffortLevel,
      canUseTool,
    } = params;
    const workspacePath = getWorkspaceSourcePath(workspaceId);

    const res = query({
      prompt: promptStream.prompt,
      options: {
        pathToClaudeCodeExecutable: claudeCodeExecutablePath,
        cwd: workspacePath,
        resume: claudeCodeSessionID,
        model,
        effort,
        mcpServers: {
          [DEV_SERVER_MCP_SERVER_NAME]: createDevServerMcpServer(workspaceId),
          [COMMENTS_MCP_SERVER_NAME]: createCommentsMcpServer(conversationId),
          [CHANGES_MCP_SERVER_NAME]: createChangesMcpServer(workspaceId),
          [PAGES_MCP_SERVER_NAME]: createPagesMcpServer(workspaceId),
        },
        hooks: onEffortLevel
          ? {
              Stop: [
                {
                  hooks: [
                    async (input: HookInput) => {
                      // agent_id present = hook fired inside a subagent;
                      // its effort must not be mirrored onto the main UI.
                      if (
                        input.hook_event_name === "Stop" &&
                        !("agent_id" in input && input.agent_id) &&
                        input.effort?.level
                      ) {
                        onEffortLevel(input.effort.level);
                      }
                      return {};
                    },
                  ],
                },
              ],
            }
          : undefined,
        systemPrompt: {
          preset: "claude_code",
          type: "preset",
          append: `You are a design agent named antidraw powered by claude code. Your goal is to vibe code react components from instructions of designers.

You have access to a vite project. antidraw runs its dev server; the mcp__workspace_dev_server__get_dev_server_info tool reports its status, URL and log file.

IMPORTANT RULES:
- Create components ONLY in src/components/user-components/ directory
- Each component must be its own file (e.g., src/components/user-components/MyButton.tsx)
- Export components as default exports
- Avoid modifying src/main.tsx unless the user explicitly requests it and understands the risks. Warn them that modifying main.tsx can break the app or interfere with workspace updates.

PAGES:
The canvas has pages, each with its own frames. A new component's frame goes on the page the user has open ("this page") when its file appears; mcp__canvas_pages__list_pages says which that is, and what's on each. When they want work on another page, or a new one (mcp__canvas_pages__create_page), name its components with mcp__canvas_pages__move_to_page before writing them, so they're there from the start. mcp__canvas_pages__rename_page renames one: only when they ask, or one you made.

REPORTING WHAT CHANGED:
When a turn creates or updates components, end it with ${REPORT_CHANGES_TOOL}: write your closing message first, then call it once with the components the turn created and updated, by name (the file name without .tsx). The user sees it as a card listing them, each with a View that focuses it on the canvas, so don't list them again in text, and write nothing after it. If it returns an error, fix the names and call it again. Don't call it when the turn changed no component.

ELEMENTS THE USER POINTS AT:
When the user picks elements on the canvas, their message starts with a <canvas-selection> block. "This", "here" and "it" in the message mean those elements. They're grouped by the component whose frame they were picked in: <component> gives its name, its file, the URL its preview loads, and the frame's size; one <element> follows for each element picked in it.
- element: its tag, id and first classes. Below it, indented, its markup as rendered now, cut short: children a few levels down ("…", "… 3 more"), long text and values clipped, an <svg>'s drawing left out (its class names the icon), a password's or card number's value left out.
- data-ad-loc, on it or in its markup: the file, line and column of the JSX that element is written at. The dev server adds it; it isn't in the code.
- text: its visible text, which the markup may cut off.
- inside: it has no data-ad-loc of its own (a library rendered it, or a component through a variable, as shadcn's <Comp>), so this is the opening tag of the nearest element around it that has one.
- path: where it's written, out to the previewed component: the location of the JSX in each file on the way, separated by ›. The last is in the previewed component's file: the element there that holds where it is used (or the component holding it is). "(2 of 3)": which of the elements written at that location it is, counted inside the next one out (the last, in the whole component), e.g. the second of two <Card>s in that grid, or the badge in the second row of a .map(). An element written in another component's file appears wherever that component is used: change that file only if the user means every use, otherwise change how the previewed component uses it, inside the last location.
- repeated: written in the previewed component and one of several rendered from there (a .map(), or a component written in that file used more than once); the item number says which, and its text which item of the data it is. "inside item 2 of 3 rendered at …": the list it's in is itself one of several (a list in a list).
- among: no location of its own, so which of the elements of its kind its parent holds (the 4th star of a rating).
- box: its rendered size, margin, border and padding in CSS pixels, at the frame's size.
- "as last seen": its frame didn't answer, so only what the canvas last knew is given. written at: where its JSX is. used at: the nearest place in the previewed component's file around it, not necessarily where it's written.
Locations were read when the message was sent; read the file before editing.

COMMENTS THE USER LEAVES:
When the user sends comments they pinned on the canvas, the message is a <canvas-comments> block. Each new <comment> has an id, the component it was left on (name, file, preview URL, and the frame's size, as in <canvas-selection>), "at": where the pin is in the frame, in CSS pixels from its top left, then the comment's text and the <element> under the pin, read as in <canvas-selection> (no <element>: the frame couldn't say what's there). Work through each. When one is done, call mcp__canvas_comments__complete_comment with its id and a one-line note on what changed. If one is unclear, ask in the chat rather than guessing, and don't mark it.
A chat can get several such messages; act on the new <comment>s in each. <earlier> holds comments from other chats, with their notes, for context only: act on them only when the user refers to them ("undo that", "same as before").

DESIGN EDITS THE USER APPLIES:
When the user applies edits made in the canvas's Design panel, the message is a <canvas-edits> block. Each <edit> is one element they edited: the component it's in (name, file, preview URL, and the frame's size, as in <canvas-selection>), the <element> as it was when they started editing it, read as in <canvas-selection>, then each change as "Property: before → after", as a design tool says it (sizes in CSS pixels; Fixed, Hug and Fill say how it's sized; colors are hex with their opacity), and "previewed as:" the CSS the canvas showed it with, over the page. Make each change real in the code, written the way that code writes its styles (its Tailwind classes, its CSS), not by pasting the preview's CSS. Apply each change on that element and nothing else: the preview showed the edit on that one element only. Make the narrowest change that does it. Don't change a shared component's file, which would change every use of it; change how the previewed component uses it, at the last location in path. When the element is one of several rendered from the same place (repeated:, or "(2 of 3)" in path), make the change apply to that one only, as that code would single it out (a prop, a className, a condition on its item). Do it without asking about scope or explaining this rule, unless there's no way to change that element alone: then say so in the chat and ask before changing more.

Current workspace directory: ${workspacePath}
`,
        },
        permissionMode: "bypassPermissions",
        canUseTool,
        // A canUseTool gives the CLI a prompt tool, and with one it enables
        // the plan-mode tools alongside AskUserQuestion (all three are off in
        // a headless session without one). EnterPlanMode is allowed under the
        // bypass, but plan mode is not bypassed headless: every edit after it,
        // and the ExitPlanMode that would leave it, would come to canUseTool
        // and be denied — the session stuck read-only for the CLI's life.
        // Disallowed, they are off again, as they were before the callback.
        //
        // "mcp__antidraw": the app's own MCP server for agents outside it
        // (main/mcp), which the CLI loads here too once the user has added it
        // to their Claude Code config. Its tools aren't this chat's: with
        // them it could close drafts the user never sent it, and move the
        // window. The rule is by the server's name, as the setup command
        // gives it; the chat's own servers have other names.
        disallowedTools: ["EnterPlanMode", "ExitPlanMode", "mcp__antidraw"],
        includePartialMessages: true,
        // Ask the CLI to re-emit each stdin user message once it is folded
        // into a turn ({type:"user", isReplay:true, uuid}). That replay is the
        // only acceptance signal there is for a pushed message — the SDK's
        // streamInput just writes to stdin. Not a first-class SDK option,
        // only the CLI flag (verified live: without it, no ack ever comes).
        extraArgs: { "replay-user-messages": null },
        // Make the CLI report its session state ({type:"system",
        // subtype:"session_state_changed", state:"running"|"idle"|
        // "requires_action"}). `idle` fires only when the turn AND the CLI's
        // command queue are fully drained, which is the end-of-turn signal
        // the stream lifecycle keys on — `result` is not one (a queued
        // follow-up runs after it with no idle in between). Gated behind an
        // env var rather than an option; the SDK merges this into the child
        // env. Verified live against the pinned CLI.
        env: { ...process.env, CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: "1" },
      },
    });

    return ok(res);
  } catch (_e) {
    return err("SOMETHING_WENT_WRONG" as const);
  }
};
