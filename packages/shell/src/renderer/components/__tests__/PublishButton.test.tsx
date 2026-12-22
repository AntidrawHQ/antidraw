// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionGlobalConfig } from "motion/react";
import { err, ok } from "neverthrow";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { PublishStreamEvent } from "@/main/api";
import { C } from "@/renderer/components/publish/shared";
import { LOG_BATCH_MS, usePublishStore } from "@/renderer/store/publish";

// The Publish button, its publish panel and its sign-in panel in jsdom, with
// main's API faked: what the panel shows as a publish goes, where focus goes,
// what Escape does, and what the panel offers when something fails.

const api = vi.hoisted(() => ({
  getAccount: vi.fn(),
  getFeatures: vi.fn(),
  signIn: vi.fn(),
  cancelSignIn: vi.fn(),
  signOut: vi.fn(),
  publishWorkspace: vi.fn(),
}));
vi.mock("@/renderer/lib/api", () => api);

const chat = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/renderer/hooks/use-send-to-chat", () => ({ useSendToChat: () => ({ send: chat.send, isPending: false }) }));
vi.mock("@/renderer/hooks/use-composer-model", () => ({
  useComposerModel: () => ({ selectedModelId: "opus", effort: "high" }),
}));

const ADA = { id: "u1", name: "Ada", email: "ada@example.com", image: null };
const failure = (status: number, code: string) => err({ status, code, message: code });

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  MotionGlobalConfig.skipAnimations = true;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
});

/** main's publish stream: pushed to by the test, or played whole. */
const channel = () => {
  const queue: PublishStreamEvent[] = [];
  let wake = () => {};
  let ended = false;
  async function* stream() {
    for (;;) {
      if (queue.length) yield queue.shift()!;
      else if (ended) return;
      else await new Promise<void>((resolve) => (wake = resolve));
    }
  }
  return {
    stream,
    push: (...events: PublishStreamEvent[]) =>
      act(async () => {
        queue.push(...events);
        wake();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }),
    end: () => {
      ended = true;
      wake();
    },
  };
};
const play = async function* (...events: PublishStreamEvent[]) {
  yield* events;
};

const LIVE: PublishStreamEvent[] = [
  { type: "step", step: "runtime" },
  { type: "meta", step: "runtime", text: "0.6.0" },
  { type: "step", step: "build" },
  { type: "log", line: "✓ built in 3.12s" },
  { type: "meta", step: "build", text: "3.1s · 451 kB" },
  { type: "step", step: "upload" },
  { type: "upload", done: 1, total: 1, unchanged: 0, file: "index.html" },
  { type: "meta", step: "upload", text: "1 files" },
  { type: "step", step: "live" },
  { type: "done", url: "https://antidraw.com/s/paper-shaders" },
];

let root: Root | undefined;
beforeEach(() => {
  for (const fn of [...Object.values(api), chat.send]) fn.mockReset();
  api.getAccount.mockResolvedValue(ok(null));
  api.getFeatures.mockResolvedValue(ok({ publish: true }));
  api.cancelSignIn.mockResolvedValue(ok(true));
  api.publishWorkspace.mockImplementation(() => play(...LIVE));
  chat.send.mockResolvedValue("c1");
  usePublishStore.setState({ runs: {} });
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

type Workspace = { id: string; name: string; siteUrl?: string; publishedAt?: number; hidden?: boolean };
const render = async (workspace: Workspace = { id: "w1", name: "Paper Shaders" }) => {
  const { PublishButton } = await import("../PublishButton");
  const client = new QueryClient();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const show = (ws: Workspace) =>
    root!.render(
      <QueryClientProvider client={client}>
        <PublishButton
          workspaceId={ws.id}
          workspaceName={ws.name}
          siteUrl={ws.siteUrl}
          publishedAt={ws.publishedAt}
          hidden={ws.hidden}
        />
      </QueryClientProvider>,
    );
  await act(async () => show(workspace));
  // The button shows once main says publishing is on.
  await settle();
  /** Switches the titlebar to another workspace, as the switcher or an agent's open_workspace does. */
  return async (ws: Workspace) => {
    await act(async () => show(ws));
    await settle();
  };
};

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
/** Long enough for the build's lines so far to show: the store holds them to show together. */
const shown = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, LOG_BATCH_MS + 20))));
const named = (name: RegExp) => (b: Element) => name.test(b.textContent ?? "") || name.test(b.getAttribute("aria-label") ?? "");
const button = (name: RegExp) => [...document.querySelectorAll("button")].find(named(name))!;
/** The titlebar's button. */
const titlebar = () => document.querySelector("button")!;
const inPanel = (name: RegExp) => [...document.querySelectorAll('[role="dialog"] button')].find(named(name)) as HTMLButtonElement;
const click = async (target: HTMLElement) => {
  await act(async () => target.click());
  await settle();
};
const key = async (key: string, shiftKey = false) => {
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
  });
  await settle();
};
const outside = async () => {
  await act(async () => {
    document.querySelector("[data-publish-overlay]")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  });
  await settle();
};
/** Publish in the titlebar, then in the confirm view. */
const publish = async () => {
  await click(titlebar());
  await click(inPanel(/^Publish( changes)?$/));
};

/** What a user sees and where focus is. */
const screen = () => {
  const dialog = document.querySelector('[role="dialog"]');
  const focused = document.activeElement;
  return {
    dialog: dialog ? [dialog.querySelector("h2")?.textContent, dialog.querySelector("p")?.textContent] : null,
    alert: document.querySelector('[role="alert"]')?.textContent ?? null,
    focus: focused === document.body ? "<body>" : (focused?.getAttribute("aria-label") ?? focused?.textContent?.trim()),
  };
};
/** The step list: ✓ done, … running, ✗ failed, · not yet. */
const steps = () =>
  [...document.querySelectorAll('[role="dialog"] .py-2.items-center')].map((row) => {
    const icon = row.querySelector("svg");
    const mark =
      icon?.getAttribute("fill") === C.done ? "✓" : icon?.getAttribute("fill") === C.error ? "✗" : icon?.classList.contains("animate-spin") ? "…" : "·";
    return `${mark} ${row.textContent}`;
  });
const actions = () => [...document.querySelectorAll('[role="dialog"] [role="alert"] + div button')].map((b) => b.textContent);

it("opens a confirm view on Publish, and starts nothing until its Publish", async () => {
  await render();
  await click(titlebar());
  expect({ ...screen(), pressed: titlebar().getAttribute("aria-expanded"), published: api.publishWorkspace.mock.calls.length })
    .toMatchInlineSnapshot(`
      {
        "alert": null,
        "dialog": [
          "Publish Paper Shaders",
          "First publish. You'll get a new link.",
        ],
        "focus": "Publish",
        "pressed": "true",
        "published": 0,
      }
    `);
});

it("puts its panel away while the button is hidden (the dashboard is up), and brings it back with the button", async () => {
  const show = await render();
  await click(titlebar());
  const open = !!document.querySelector('[role="dialog"]');
  await show({ id: "w1", name: "Paper Shaders", hidden: true });
  const hidden = !!document.querySelector('[role="dialog"]');
  await show({ id: "w1", name: "Paper Shaders" });
  expect({ open, hidden, back: screen().dialog?.[0] ?? null }).toEqual({ open: true, hidden: false, back: "Publish Paper Shaders" });
});

it("says where a republish goes and when it last went live", async () => {
  await render({ id: "w1", name: "Paper Shaders", siteUrl: "https://antidraw.com/s/paper-shaders", publishedAt: Date.now() - 2 * 86_400_000 });
  await click(titlebar());
  expect(screen()).toMatchInlineSnapshot(`
    {
      "alert": null,
      "dialog": [
        "Publish Paper Shaders",
        "antidraw.com/s/paper-shaders · live 2d ago",
      ],
      "focus": "Publish changes",
    }
  `);
});

it("shows each step as it runs, can't be closed meanwhile, and ends on the link", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  const c = channel();
  api.publishWorkspace.mockImplementation(c.stream);
  await render();
  await publish();
  await c.push(
    { type: "step", step: "runtime" },
    { type: "meta", step: "runtime", text: "0.6.0" },
    { type: "step", step: "build" },
    { type: "log", line: "vite v7.0.6 building for production..." },
    { type: "log", line: "transforming..." },
  );
  await shown();
  const building = { steps: steps(), log: [...document.querySelectorAll('[role="dialog"] span.block.font-mono')].map((line) => line.textContent), button: titlebar().textContent };
  await key("Escape");
  await outside();
  const stillOpen = screen().dialog;
  await c.push(
    { type: "meta", step: "build", text: "3.1s · 451 kB" },
    { type: "step", step: "upload" },
    { type: "upload", done: 3, total: 11, unchanged: 31, file: "assets/index.js" },
  );
  const uploading = { steps: steps(), button: titlebar().textContent };
  await c.push(
    { type: "meta", step: "upload", text: "11 sent · 31 cached" },
    { type: "step", step: "live" },
    { type: "done", url: "https://antidraw.com/s/paper-shaders" },
  );
  c.end();
  await settle();
  const live = { ...screen(), link: document.querySelector('[role="dialog"] .font-mono')?.textContent, button: titlebar().textContent };
  await click(inPanel(/^Close$/));
  await click(titlebar());
  expect({ building, stillOpen, uploading, live, reopened: screen().dialog, published: api.publishWorkspace.mock.calls })
    .toMatchInlineSnapshot(`
      {
        "building": {
          "button": "Building",
          "log": [
            "vite v7.0.6 building for production...",
            "transforming...",
          ],
          "steps": [
            "✓ Checking accountada",
            "✓ Checking runtime0.6.0",
            "… Building site",
            "· Uploading files",
            "· Going live",
          ],
        },
        "live": {
          "alert": null,
          "button": "Published",
          "dialog": [
            "Paper Shaders is live",
            "Your link is ready to share.",
          ],
          "focus": "Paper Shaders is live",
          "link": "antidraw.com/s/paper-shaders",
        },
        "published": [
          [
            "w1",
          ],
        ],
        "reopened": [
          "Publish Paper Shaders",
          "First publish. You'll get a new link.",
        ],
        "stillOpen": [
          "Publishing Paper Shaders",
          "First publish.",
        ],
        "uploading": {
          "button": "Uploading",
          "steps": [
            "✓ Checking accountada",
            "✓ Checking runtime0.6.0",
            "✓ Building site3.1s · 451 kB",
            "… Uploading files27%",
            "· Going live",
          ],
        },
      }
    `);
});

/** main's publish response as fetch gets it: each `send` is one chunk of its body. */
const response = () => {
  let body!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start: (controller) => void (body = controller) });
  vi.spyOn(window, "fetch").mockResolvedValue(new Response(stream, { headers: { "content-type": "text/event-stream" } }));
  return {
    send: (...events: PublishStreamEvent[]) =>
      act(async () => {
        body.enqueue(new TextEncoder().encode(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("")));
        await new Promise((resolve) => setTimeout(resolve, 0));
      }),
    end: () => body.close(),
  };
};

it("takes a build that prints hundreds of lines at once, shows the last of them, and ends on the link", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  // The real stream, from fetch on: how fast its events reach the store is the point.
  const { publishWorkspace } = await vi.importActual<typeof import("@/renderer/lib/api")>("@/renderer/lib/api");
  api.publishWorkspace.mockImplementation(publishWorkspace);
  const main = response();
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await render();
    await publish();
    // vite prints a line for each file it writes.
    await main.send(
      { type: "step", step: "runtime" },
      { type: "step", step: "build" },
      ...Array.from({ length: 600 }, (_, i): PublishStreamEvent => ({ type: "log", line: `dist/assets/chunk-${i}.js` })),
    );
    await shown();
    const lines = [...document.querySelectorAll('[role="dialog"] span.block.font-mono')].map((line) => line.textContent);
    const building = { dialog: screen().dialog, lines: lines.length, first: lines[0], last: lines.at(-1) };
    await main.send(
      { type: "log", line: "✓ built in 3.12s" },
      { type: "meta", step: "build", text: "3.1s · 451 kB" },
      { type: "step", step: "upload" },
      // Not held as the lines are: a change, and a render, for each.
      ...Array.from({ length: 200 }, (_, i): PublishStreamEvent => ({ type: "upload", done: i + 1, total: 200, unchanged: 0, file: `assets/chunk-${i}.js` })),
      { type: "step", step: "live" },
      { type: "done", url: "https://antidraw.com/s/paper-shaders" },
    );
    main.end();
    await settle();
    expect({ building, live: { ...screen(), steps: steps() }, errors: errors.mock.calls }).toMatchInlineSnapshot(`
      {
        "building": {
          "dialog": [
            "Publishing Paper Shaders",
            "First publish.",
          ],
          "first": "dist/assets/chunk-100.js",
          "last": "dist/assets/chunk-599.js",
          "lines": 500,
        },
        "errors": [],
        "live": {
          "alert": null,
          "dialog": [
            "Paper Shaders is live",
            "Your link is ready to share.",
          ],
          "focus": "Paper Shaders is live",
          "steps": [],
        },
      }
    `);
  } finally {
    vi.restoreAllMocks();
  }
});

it("keeps a build's error open, and sends it to a new chat on Ask agent", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  api.publishWorkspace.mockImplementation(() =>
    play(
      { type: "step", step: "runtime" },
      { type: "step", step: "build" },
      { type: "log", line: "error during build:" },
      { type: "error", code: "BUILD_FAILED", message: "Couldn't build the workspace.\nerror during build:\nCard.tsx:2:0: ERROR: Unexpected end of file" },
    ),
  );
  await render();
  await publish();
  const failed = { ...screen(), steps: steps(), actions: actions(), button: titlebar().textContent };
  await click(inPanel(/Ask agent/));
  await click(inPanel(/Sent to agent/)); // once is enough
  expect({ failed, sent: chat.send.mock.calls, actions: actions() }).toMatchInlineSnapshot(`
    {
      "actions": [
        "Sent to agent",
        "Try again",
      ],
      "failed": {
        "actions": [
          "Ask agent",
          "Try again",
        ],
        "alert": "Couldn't build the workspace.",
        "button": "Publish",
        "dialog": [
          "Couldn't publish",
          "First publish.",
        ],
        "focus": "Publish Paper Shaders",
        "steps": [
          "✓ Checking accountada",
          "✓ Checking runtime",
          "✗ Building site",
          "· Uploading files",
          "· Going live",
        ],
      },
      "sent": [
        [
          {
            "effort": "high",
            "model": "opus",
            "prompt": "Publishing Paper Shaders failed: \`vite build\` couldn't build the workspace. Fix the error so the site builds.

    \`\`\`
    error during build:
    Card.tsx:2:0: ERROR: Unexpected end of file
    \`\`\`",
            "target": {
              "conversationId": null,
              "workspaceId": "w1",
            },
            "title": "Fix the build error in Paper Shaders",
          },
        ],
      ],
    }
  `);
});

it("offers the way forward that fits each failure, and Try again runs it all again", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  const failing = (step: "runtime" | "upload", code: string, message: string) => () =>
    play({ type: "step", step: "runtime" }, ...(step === "upload" ? [{ type: "step", step: "upload" } as const] : []), { type: "error", code, message });
  api.publishWorkspace
    .mockImplementationOnce(failing("runtime", "RUNTIME_TOO_OLD", "This workspace has @antidrawapp/runtime 0.4.2. Publishing needs 0.5.0 or later."))
    .mockImplementationOnce(failing("upload", "UPLOAD_FAILED", "Couldn't upload the site: the connection was reset"));
  await render();
  await publish();
  const oldRuntime = { alert: screen().alert, steps: steps(), actions: actions() };
  await click(inPanel(/Try again/));
  const uploadDropped = { alert: screen().alert, actions: actions() };
  await click(inPanel(/Resume upload/));
  expect({ oldRuntime, uploadDropped, live: screen().dialog, published: api.publishWorkspace.mock.calls.length }).toMatchInlineSnapshot(`
    {
      "live": [
        "Paper Shaders is live",
        "Your link is ready to share.",
      ],
      "oldRuntime": {
        "actions": [
          "Try again",
        ],
        "alert": "This workspace has @antidrawapp/runtime 0.4.2. Publishing needs 0.5.0 or later.",
        "steps": [
          "✓ Checking accountada",
          "✗ Checking runtime",
          "· Building site",
          "· Uploading files",
          "· Going live",
        ],
      },
      "published": 3,
      "uploadDropped": {
        "actions": [
          "Resume upload",
        ],
        "alert": "Couldn't upload the site: the connection was reset",
      },
    }
  `);
});

it("keeps a failure until it's tried again, even across closing the panel", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  api.publishWorkspace.mockImplementation(() => play({ type: "error", code: "SERVER_ERROR", message: "Couldn't reach Antidraw. Check your connection and try again." }));
  await render();
  await publish();
  await key("Escape");
  const closed = { dialog: screen().dialog, button: titlebar().textContent };
  await click(titlebar());
  expect({ closed, reopened: screen() }).toMatchInlineSnapshot(`
    {
      "closed": {
        "button": "Publish",
        "dialog": null,
      },
      "reopened": {
        "alert": "Couldn't reach Antidraw. Check your connection and try again.",
        "dialog": [
          "Couldn't publish",
          "First publish.",
        ],
        "focus": "Publish Paper Shaders",
      },
    }
  `);
});

it("fails the account step when the account can't be checked, and retries on Try again", async () => {
  api.getAccount.mockResolvedValue(failure(502, "SERVER_UNREACHABLE")); // at launch and on the click
  await render();
  await publish();
  const unreachable = { ...screen(), steps: steps() };
  api.getAccount.mockResolvedValue(ok(ADA));
  await click(inPanel(/Try again/));
  expect({ unreachable, retried: { dialog: screen().dialog, published: api.publishWorkspace.mock.calls } }).toMatchInlineSnapshot(`
    {
      "retried": {
        "dialog": [
          "Paper Shaders is live",
          "Your link is ready to share.",
        ],
        "published": [
          [
            "w1",
          ],
        ],
      },
      "unreachable": {
        "alert": "Couldn't reach Antidraw. Check your connection and try again.",
        "dialog": [
          "Couldn't publish",
          "First publish.",
        ],
        "focus": "Publish Paper Shaders",
        "steps": [
          "✗ Checking account",
          "· Checking runtime",
          "· Building site",
          "· Uploading files",
          "· Going live",
        ],
      },
    }
  `);
});

it("asks again on every run, so a sign-in that finished elsewhere publishes", async () => {
  await render();
  api.getAccount.mockResolvedValue(ok(ADA)); // signed in after the app loaded
  await publish();
  expect({ dialog: screen().dialog, published: api.publishWorkspace.mock.calls.length }).toMatchInlineSnapshot(`
    {
      "dialog": [
        "Paper Shaders is live",
        "Your link is ready to share.",
      ],
      "published": 1,
    }
  `);
});

it("checks the account once for a double click on Try again", async () => {
  api.getAccount.mockResolvedValue(failure(502, "SERVER_UNREACHABLE"));
  await render();
  await publish();
  const check = deferred<unknown>();
  api.getAccount.mockReturnValue(check.promise);
  await act(async () => {
    inPanel(/Try again/).click();
    inPanel(/Try again/)?.click();
  });
  const checking = steps();
  await act(async () => check.resolve(ok(ADA)));
  await settle();
  expect({ checking, checks: api.getAccount.mock.calls.length, published: api.publishWorkspace.mock.calls.length }).toMatchInlineSnapshot(`
    {
      "checking": [
        "… Checking account",
        "· Checking runtime",
        "· Building site",
        "· Uploading files",
        "· Going live",
      ],
      "checks": 3,
      "published": 1,
    }
  `);
});

it("opens the sign-in panel when signed out, keeps Tab inside, and gives focus back on Escape", async () => {
  await render();
  await publish();
  const opened = screen();
  await key("Tab"); // from the last control…
  const wrapped = screen().focus; // …to the first
  await key("Escape");
  expect({ opened, wrapped, closed: screen(), published: api.publishWorkspace.mock.calls.length }).toMatchInlineSnapshot(`
    {
      "closed": {
        "alert": null,
        "dialog": null,
        "focus": "Publish",
      },
      "opened": {
        "alert": null,
        "dialog": [
          "Sign in to publish",
          "Once you're signed in, Paper Shaders goes live on a link you can share.",
        ],
        "focus": "Sign in with Google",
      },
      "published": 0,
      "wrapped": "Close",
    }
  `);
});

it("goes back to Sign in on Escape while waiting for Google, and keeps focus on the button", async () => {
  api.signIn.mockReturnValue(new Promise(() => {}));
  await render();
  await publish();
  await click(button(/Sign in with Google/));
  const waiting = { ...screen(), ariaDisabled: button(/Waiting for Google/).getAttribute("aria-disabled") };
  await key("Escape");
  expect({ waiting, afterEscape: screen(), cancelled: api.cancelSignIn.mock.calls.length }).toMatchInlineSnapshot(`
    {
      "afterEscape": {
        "alert": null,
        "dialog": [
          "Sign in to publish",
          "Once you're signed in, Paper Shaders goes live on a link you can share.",
        ],
        "focus": "Sign in with Google",
      },
      "cancelled": 1,
      "waiting": {
        "alert": null,
        "ariaDisabled": "true",
        "dialog": [
          "Sign in to publish",
          "Finish signing in with Google in your browser. We'll publish right after.",
        ],
        "focus": "Waiting for Google…",
      },
    }
  `);
});

it("says why sign-in failed, and leaves focus on Try again", async () => {
  api.signIn.mockResolvedValue(failure(401, "ACCESS_DENIED"));
  await render();
  await publish();
  await click(button(/Sign in with Google/));
  expect(screen()).toMatchInlineSnapshot(`
    {
      "alert": "Sign-in was declined in Google.",
      "dialog": [
        "Sign in to publish",
        "Once you're signed in, Paper Shaders goes live on a link you can share.",
      ],
      "focus": "Try again",
    }
  `);
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

it("publishes once, after a beat of Connected, when sign-in succeeds", async () => {
  api.signIn.mockResolvedValue(ok(ADA));
  await render();
  await publish();
  await click(button(/Sign in with Google/));
  const connected = { label: button(/Connected/)?.textContent, published: api.publishWorkspace.mock.calls.length };
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 600))));
  expect({ connected, after: { dialog: screen().dialog, steps: steps(), published: api.publishWorkspace.mock.calls.length } })
    .toMatchInlineSnapshot(`
      {
        "after": {
          "dialog": [
            "Paper Shaders is live",
            "Your link is ready to share.",
          ],
          "published": 1,
          "steps": [],
        },
        "connected": {
          "label": "Connected",
          "published": 0,
        },
      }
    `);
});

it("doesn't publish when sign-in finishes after the panel was closed", async () => {
  const signedIn = deferred<unknown>();
  api.signIn.mockReturnValue(signedIn.promise);
  await render();
  await publish();
  await click(button(/Sign in with Google/));
  await click(button(/^Close$/));
  await act(async () => signedIn.resolve(ok(ADA)));
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 600))));
  expect({ dialog: screen().dialog, published: api.publishWorkspace.mock.calls.length }).toMatchInlineSnapshot(`
    {
      "dialog": null,
      "published": 0,
    }
  `);
});

it("asks to sign in again when the publish finds the session gone", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  api.publishWorkspace.mockImplementation(() => play({ type: "step", step: "runtime" }, { type: "error", code: "SIGNED_OUT", message: "Not signed in" }));
  await render();
  await publish();
  expect({ dialog: screen().dialog, button: titlebar().textContent }).toMatchInlineSnapshot(`
    {
      "button": "Publish",
      "dialog": [
        "Sign in to publish",
        "Once you're signed in, Paper Shaders goes live on a link you can share.",
      ],
    }
  `);
});

it("ignores Enter on the panel as it closes", async () => {
  await render();
  await publish();
  await act(async () => {
    const signIn = button(/Sign in with Google/);
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    signIn.click(); // Enter on the focused button, before the exit animation ends
  });
  await settle();
  expect({ dialog: screen().dialog, signIns: api.signIn.mock.calls.length }).toMatchInlineSnapshot(`
    {
      "dialog": null,
      "signIns": 0,
    }
  `);
});

it("takes clicks outside the panel: closes it, but not while waiting for Google", async () => {
  api.signIn.mockReturnValue(new Promise(() => {}));
  await render();
  await publish();
  await click(button(/Sign in with Google/));
  await outside();
  const waiting = screen().dialog?.[1];
  await key("Escape"); // back to Sign in
  await outside();
  expect({ waiting, afterOutsideClick: screen().dialog }).toMatchInlineSnapshot(`
    {
      "afterOutsideClick": null,
      "waiting": "Finish signing in with Google in your browser. We'll publish right after.",
    }
  `);
});

it("ignores Escape on the panel while it animates out", async () => {
  MotionGlobalConfig.skipAnimations = false;
  try {
    api.signIn.mockReturnValue(new Promise(() => {}));
    await render();
    await publish();
    await click(button(/Sign in with Google/));
    await act(async () => button(/^Close$/).click());
    await key("Escape"); // reaches the exiting panel
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 400))));
    expect(screen().dialog).toMatchInlineSnapshot(`null`);
  } finally {
    MotionGlobalConfig.skipAnimations = true;
  }
});

it("puts focus on Try again when sign-in fails while focus is on Cancel", async () => {
  const signedIn = deferred<unknown>();
  api.signIn.mockReturnValue(signedIn.promise);
  await render();
  await publish();
  await click(button(/Sign in with Google/));
  await act(async () => button(/^Cancel$/).focus());
  await act(async () => signedIn.resolve(failure(408, "TIMED_OUT")));
  await settle();
  expect(screen()).toMatchInlineSnapshot(`
    {
      "alert": "Sign-in timed out. Try again.",
      "dialog": [
        "Sign in to publish",
        "Once you're signed in, Paper Shaders goes live on a link you can share.",
      ],
      "focus": "Try again",
    }
  `);
});

it("shows no Publish button until publishing is on, or while that can't be told", async () => {
  const shown = async () => {
    await render();
    const found = [...document.querySelectorAll("button")].some((b) => /Publish/.test(b.textContent ?? ""));
    act(() => root?.unmount());
    root = undefined;
    return found;
  };
  api.getFeatures.mockResolvedValue(ok({ publish: false }));
  const off = await shown();
  api.getFeatures.mockResolvedValue(failure(500, "NETWORK_ERROR"));
  const unknown = await shown();
  api.getFeatures.mockResolvedValue(ok({ publish: true }));
  expect({ off, unknown, on: await shown() }).toMatchInlineSnapshot(`
    {
      "off": false,
      "on": true,
      "unknown": false,
    }
  `);
});

it("says publishing isn't available when the server refuses, then hides the button once closed", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  api.publishWorkspace.mockImplementation(() =>
    play({ type: "step", step: "runtime" }, { type: "error", code: "PUBLISH_DISABLED", message: "Publishing isn't available yet." }),
  );
  await render();
  // Turned off for this user since the button showed.
  api.getFeatures.mockResolvedValue(ok({ publish: false }));
  await publish();
  const refused = screen().alert;
  await key("Escape");
  expect({
    refused,
    asked: api.getFeatures.mock.calls.length,
    afterClose: document.querySelectorAll("button").length,
    run: usePublishStore.getState().runs.w1 ?? null,
  }).toMatchInlineSnapshot(`
    {
      "afterClose": 0,
      "asked": 2,
      "refused": "Publishing isn't available yet.",
      "run": null,
    }
  `);
});

it("shows the rest of a failure's message: which files are too big, and what to do", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  api.publishWorkspace.mockImplementation(() =>
    play(
      { type: "step", step: "runtime" },
      {
        type: "error",
        code: "FILE_TOO_LARGE",
        message: "A file is too big to publish. Each file can be up to 25 MB:\n  assets/video.mp4 (40 MB)\nDelete it or add it to .gitignore, then publish again.",
      },
    ),
  );
  await render();
  await publish();
  expect({ alert: screen().alert, detail: document.querySelector('[role="alert"] pre')?.textContent, steps: steps() })
    .toMatchInlineSnapshot(`
      {
        "alert": "A file is too big to publish. Each file can be up to 25 MB:  assets/video.mp4 (40 MB)
      Delete it or add it to .gitignore, then publish again.",
        "detail": "  assets/video.mp4 (40 MB)
      Delete it or add it to .gitignore, then publish again.",
        "steps": [
          "✓ Checking accountada",
          "✗ Checking runtime",
          "· Building site",
          "· Uploading files",
          "· Going live",
        ],
      }
    `);
});

it("says where an upload stopped only when it knows", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  const stopped = (file: string) => () =>
    play(
      { type: "step", step: "upload" },
      { type: "upload", done: 2, total: 5, unchanged: 0, file },
      { type: "error", code: "UPLOAD_FAILED", message: "Couldn't upload the site: the connection was reset" },
    );
  const label = () => document.querySelector('[role="dialog"] .rounded-md span.font-mono')?.textContent;
  api.publishWorkspace.mockImplementationOnce(stopped("")).mockImplementationOnce(stopped("assets/video.mp4"));
  await render();
  await publish();
  const unknown = label();
  await click(inPanel(/Resume upload/));
  expect({ unknown, named: label() }).toMatchInlineSnapshot(`
    {
      "named": "stopped at assets/video.mp4",
      "unknown": "stopped",
    }
  `);
});

it("closes the panel on a switch to another workspace, and the run goes on for its own", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  const c = channel();
  api.publishWorkspace.mockImplementation(c.stream);
  const switchTo = await render({ id: "w1", name: "Paper Shaders" });
  await publish();
  await c.push({ type: "step", step: "runtime" }, { type: "step", step: "build" });
  // An agent opens another workspace while this one builds.
  await switchTo({ id: "w2", name: "Field Notes" });
  const switched = { dialog: screen().dialog, overlay: !!document.querySelector("[data-publish-overlay]"), button: titlebar().textContent };
  // That workspace's own panel opens and closes as usual.
  await click(titlebar());
  const other = screen().dialog;
  await key("Escape");
  const otherClosed = screen().dialog;
  await c.push(
    { type: "step", step: "upload" },
    { type: "step", step: "live" },
    { type: "done", url: "https://antidraw.com/s/paper-shaders" },
  );
  c.end();
  await switchTo({ id: "w1", name: "Paper Shaders" });
  const back = titlebar().textContent;
  await click(titlebar());
  expect({ switched, other, otherClosed, back, reopened: screen().dialog, published: api.publishWorkspace.mock.calls })
    .toMatchInlineSnapshot(`
      {
        "back": "Published",
        "other": [
          "Publish Field Notes",
          "First publish. You'll get a new link.",
        ],
        "otherClosed": null,
        "published": [
          [
            "w1",
          ],
        ],
        "reopened": [
          "Paper Shaders is live",
          "Your link is ready to share.",
        ],
        "switched": {
          "button": "Publish",
          "dialog": null,
          "overlay": false,
        },
      }
    `);
});

it("doesn't publish when sign-in finishes after a switch to another workspace, and ends the browser flow", async () => {
  const signedIn = deferred<unknown>();
  api.signIn.mockReturnValue(signedIn.promise);
  const switchTo = await render({ id: "w1", name: "Paper Shaders" });
  await publish();
  await click(button(/Sign in with Google/));
  await switchTo({ id: "w2", name: "Field Notes" });
  const cancelled = api.cancelSignIn.mock.calls.length;
  await act(async () => signedIn.resolve(ok(ADA)));
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 600))));
  expect({ cancelled, dialog: screen().dialog, published: api.publishWorkspace.mock.calls.length, runs: usePublishStore.getState().runs })
    .toMatchInlineSnapshot(`
      {
        "cancelled": 1,
        "dialog": null,
        "published": 0,
        "runs": {},
      }
    `);
});

/** The line under a run's header, if any. */
const hint = () => [...document.querySelectorAll('[role="dialog"] p')].find((p) => /taking a while/i.test(p.textContent ?? ""))?.textContent ?? null;

it("lets a run that's gone quiet for a while be closed, and it keeps going", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const { STALLED_MS } = await import("../PublishButton");
    api.getAccount.mockResolvedValue(ok(ADA));
    const c = channel();
    api.publishWorkspace.mockImplementation(c.stream);
    await render();
    await publish();
    await c.push({ type: "step", step: "runtime" }, { type: "step", step: "build" });
    await act(async () => void vi.advanceTimersByTime(STALLED_MS - 1000));
    const quiet = { close: !!inPanel(/^Close$/), hint: hint() };
    // A line of output starts the wait again, once it shows.
    await c.push({ type: "log", line: "transforming..." });
    await act(async () => void vi.advanceTimersByTime(LOG_BATCH_MS));
    await act(async () => void vi.advanceTimersByTime(STALLED_MS - 1000));
    const heard = !!inPanel(/^Close$/);
    await act(async () => void vi.advanceTimersByTime(1000));
    const stalled = { close: !!inPanel(/^Close$/), hint: hint() };
    await key("Escape");
    const closed = { dialog: screen().dialog, overlay: !!document.querySelector("[data-publish-overlay]"), button: titlebar().textContent };
    await c.push({ type: "step", step: "upload" }, { type: "step", step: "live" }, { type: "done", url: "https://antidraw.com/s/paper-shaders" });
    c.end();
    await settle();
    expect({ quiet, heard, stalled, closed, finished: titlebar().textContent }).toMatchInlineSnapshot(`
      {
        "closed": {
          "button": "Building",
          "dialog": null,
          "overlay": false,
        },
        "finished": "Published",
        "heard": false,
        "quiet": {
          "close": false,
          "hint": null,
        },
        "stalled": {
          "close": true,
          "hint": "This is taking a while. Closing this won't stop it.",
        },
      }
    `);
  } finally {
    vi.useRealTimers();
  }
});

it("says Publish changes and Updated on the same link for a site published before its time was kept", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  // Live before published_at: a link, and no time.
  await render({ id: "w1", name: "Paper Shaders", siteUrl: "https://antidraw.com/s/paper-shaders" });
  await click(titlebar());
  const confirm = { dialog: screen().dialog, action: inPanel(/^Publish( changes)?$/).textContent };
  await click(inPanel(/^Publish( changes)?$/));
  const live = screen().dialog;
  await click(inPanel(/^Close$/));
  // The server no longer had the site, so it made a new one: a new link.
  api.publishWorkspace.mockImplementation(() => play(...LIVE.slice(0, -1), { type: "done", url: "https://antidraw.com/s/paper-shaders-2" }));
  await publish();
  expect({ confirm, live, replaced: screen().dialog }).toMatchInlineSnapshot(`
    {
      "confirm": {
        "action": "Publish changes",
        "dialog": [
          "Publish Paper Shaders",
          "antidraw.com/s/paper-shaders",
        ],
      },
      "live": [
        "Paper Shaders is live",
        "Updated on the same link.",
      ],
      "replaced": [
        "Paper Shaders is live",
        "Your link is ready to share.",
      ],
    }
  `);
});

it("keeps counting a quiet run's wait across a switch away and back", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const { STALLED_MS } = await import("../PublishButton");
    api.getAccount.mockResolvedValue(ok(ADA));
    const c = channel();
    api.publishWorkspace.mockImplementation(c.stream);
    const switchTo = await render({ id: "w1", name: "Paper Shaders" });
    await publish();
    await c.push({ type: "step", step: "runtime" }, { type: "step", step: "build" });
    await act(async () => void vi.advanceTimersByTime(STALLED_MS));
    await key("Escape");
    await switchTo({ id: "w2", name: "Field Notes" });
    await switchTo({ id: "w1", name: "Paper Shaders" });
    await click(titlebar());
    // Still stuck: closable at once, not another wait from the remount.
    expect({ dialog: screen().dialog, close: !!inPanel(/^Close$/), hint: hint() }).toMatchInlineSnapshot(`
      {
        "close": true,
        "dialog": [
          "Publishing Paper Shaders",
          "First publish.",
        ],
        "hint": "This is taking a while. Closing this won't stop it.",
      }
    `);
  } finally {
    vi.useRealTimers();
  }
});

it("goes to sign-in when a run started before a switch away and back finds the session gone", async () => {
  api.getAccount.mockResolvedValue(ok(ADA));
  const c = channel();
  api.publishWorkspace.mockImplementation(c.stream);
  const switchTo = await render({ id: "w1", name: "Paper Shaders" });
  await publish();
  await c.push({ type: "step", step: "runtime" }, { type: "step", step: "build" });
  await switchTo({ id: "w2", name: "Field Notes" });
  await switchTo({ id: "w1", name: "Paper Shaders" });
  await click(titlebar());
  const watching = screen().dialog;
  await c.push({ type: "error", code: "SIGNED_OUT", message: "Not signed in" });
  c.end();
  await settle();
  expect({ watching, after: screen().dialog, button: titlebar().textContent, run: usePublishStore.getState().runs.w1 ?? null })
    .toMatchInlineSnapshot(`
      {
        "after": [
          "Sign in to publish",
          "Once you're signed in, Paper Shaders goes live on a link you can share.",
        ],
        "button": "Publish",
        "run": null,
        "watching": [
          "Publishing Paper Shaders",
          "First publish.",
        ],
      }
    `);
});
