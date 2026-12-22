import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Popover as PopoverPrimitive } from "radix-ui";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import type { Account } from "@/main/api";
import antidrawIcon from "@/renderer/assets/antidraw-icon.svg";
import { AccountRequestError, useAccount, useCancelSignIn, useFeatures, useSignIn } from "@/renderer/lib/account-ops";
import { track } from "@/renderer/lib/analytics";
import { GoogleSignInButton } from "@/renderer/components/GoogleSignInButton";
import { queryKeys } from "@/renderer/lib/query-keys";
import { formatRelativeTime } from "@/renderer/lib/time-utils";
import { CoversCanvas } from "@/renderer/lib/thumbnail";
import { useComposerModel } from "@/renderer/hooks/use-composer-model";
import { useSendToChat } from "@/renderer/hooks/use-send-to-chat";
import {
  beginPublish,
  clearPublish,
  failPublish,
  isCurrentRun,
  isRunning,
  runPublish,
  setPublishMeta,
  setSentToAgent,
  usePublishStore,
} from "@/renderer/store/publish";
import PublishPanel from "./publish/PublishPanel";
import PublishTitlebarButton, { type ButtonMode } from "./publish/PublishTitlebarButton";
import { EXIT, SPRING, type PublishState } from "./publish/shared";

/* ────────────────────────────────────────────────────────────
   Publish button for the titlebar, and the panel under it.

   Publish opens a confirm view (where the site goes, who can see
   it); its Publish starts the run, which the panel shows step by
   step (store/publish.ts) until the site is live or a step fails.
   Signed out, the confirm view gives way to a minimal sign-in
   panel: Antidraw icon, one-line title, a single "Sign in with
   Google" button that carries every state. Once signed in, the run
   picks up in the publish panel.

   Both are one modal Radix popover: it traps focus, gives it back
   to the Publish button on close, and takes Escape only when it's
   the topmost layer. It can't be closed while publishing, unless
   the run has gone quiet for a while (STALLED_MS).

   Each workspace gets its own (PublishButton keys it): a switch
   unmounts the last one, closing its panel and dropping a sign-in
   it was waiting on, and a run already going carries on in the
   store.
   ──────────────────────────────────────────────────────────── */

// An inline style: light-dark(light, dark), as publish/shared.tsx's C.
const RED = "light-dark(#cc3110, oklch(0.704 0.191 22.216))";

// How long "Connected" shows before publishing starts.
const LINKED_BEAT_MS = 500;

// How long a run can go without a word before its panel can be closed. A
// build or a push can be quiet that long and still be fine, so closing
// doesn't stop it (the titlebar button keeps showing it); but a run that's
// stuck, behind a proxy that never answers say, mustn't hold the app.
// Counted from the run's own heardAt, so a remount doesn't start it over.
export const STALLED_MS = 60_000;

type Panel = "publish" | "signin";

type SignInStep = "signin" | "waiting" | "error";

const problem = (code: string) => {
  switch (code) {
    case "SERVER_UNREACHABLE":
      return "Couldn't reach Antidraw. Check your connection and try again.";
    case "TIMED_OUT":
      return "Sign-in timed out. Try again.";
    case "ACCESS_DENIED":
      return "Sign-in was declined in Google.";
    default:
      return "Something went wrong. Try again.";
  }
};

const lastPublished = (at: Date | string | number | null | undefined) => {
  if (!at) return undefined;
  const ago = formatRelativeTime(new Date(at));
  return ago === "now" ? "just now" : `${ago} ago`;
};

// The message the agent gets for a build that failed, in a new chat.
const fixBuildPrompt = (name: string, error: string) =>
  [
    `Publishing ${name} failed: \`vite build\` couldn't build the workspace. Fix the error so the site builds.`,
    "",
    "```",
    error,
    "```",
  ].join("\n");

type PublishButtonProps = {
  workspaceId: string;
  workspaceName: string;
  siteUrl?: string | null;
  publishedAt?: Date | string | number | null;
  // Out of sight (the dashboard is showing) with a flow maybe under way: a
  // panel it comes to waits until the button is back, rather than opening
  // anchored to nothing over the dashboard.
  hidden?: boolean;
};

// Keyed by workspace, so a switch can't leave a panel showing one workspace
// while it acts on another.
export const PublishButton = (props: PublishButtonProps) => <WorkspacePublishButton key={props.workspaceId} {...props} />;

const WorkspacePublishButton = ({
  workspaceId,
  workspaceName,
  siteUrl = null,
  publishedAt = null,
  hidden = false,
}: PublishButtonProps) => {
  const reduce = !!useReducedMotion();
  const queryClient = useQueryClient();
  const [panel, setPanelState] = useState<Panel | null>(null);
  const [signInStep, setSignInStepState] = useState<SignInStep>("signin");
  const [linked, setLinkedState] = useState(false); // brief green beat before the run starts
  // Why sign-in failed.
  const [signInError, setSignInError] = useState<string | null>(null);
  // Counts failures, so the same message is announced again on a retry.
  const [attempt, setAttempt] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const publishButton = useRef<HTMLButtonElement>(null);
  const signInButton = useRef<HTMLButtonElement>(null);
  const run = usePublishStore((s) => s.runs[workspaceId]);

  // Live copies of the state, for guards and callbacks that run from an old
  // render: a mutation callback, or the panel while it animates out (it keeps
  // its last handlers and can still take a click, Enter or Escape). Each is
  // set together with its state, so a second click in the same frame already
  // sees the first.
  const panelRef = useRef(panel);
  const signInStepRef = useRef(signInStep);
  const linkedRef = useRef(linked);
  const [stalled, setStalledState] = useState(false);
  const stalledRef = useRef(stalled);
  const setPanel = (next: Panel | null) => {
    panelRef.current = next;
    setPanelState(next);
  };
  const setSignInStep = (next: SignInStep) => {
    signInStepRef.current = next;
    setSignInStepState(next);
  };
  const setLinked = (next: boolean) => {
    linkedRef.current = next;
    setLinkedState(next);
  };
  const setStalled = (next: boolean) => {
    stalledRef.current = next;
    setStalledState(next);
  };
  // The workspace as it is now, for a run that starts from an old render (the
  // sign-in's callback): a publish just now changes its link and time.
  const props = useRef({ workspaceName, siteUrl, publishedAt });
  props.current = { workspaceName, siteUrl, publishedAt };
  const site = (): PublishState["site"] => ({
    name: props.current.workspaceName,
    url: props.current.siteUrl,
    lastPublished: lastPublished(props.current.publishedAt),
    republish: !!props.current.siteUrl,
  });

  const { refetch: refetchAccount } = useAccount();
  const { data: features } = useFeatures();
  const signInMutation = useSignIn();
  const cancelSignInMutation = useCancelSignIn();
  const sendToChat = useSendToChat();
  const composer = useComposerModel(null, undefined);

  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  // Unmounted by a workspace switch: whatever it was doing in its panel stops
  // there (a sign-in that finishes after doesn't publish), and the browser
  // flow main is waiting on ends.
  useEffect(
    () => () => {
      clear();
      abandonSignIn();
      panelRef.current = null;
    },
    [],
  );
  const later = (ms: number, fn: () => void) => timers.current.push(setTimeout(fn, ms));

  const publishing = () => isRunning(usePublishStore.getState().runs[workspaceId]);
  // Whether the open panel may close (its Close button), and whether Escape
  // or a click outside closes it: not while publishing (unless it's stalled),
  // nor while waiting for Google, which includes the Connected beat.
  const canClose = () =>
    panelRef.current === "publish" ? !publishing() || stalledRef.current : panelRef.current === "signin";
  const canDismiss = () => canClose() && !(panelRef.current === "signin" && signInStepRef.current === "waiting");
  const canAct = () =>
    panelRef.current === "signin" && (signInStepRef.current === "signin" || signInStepRef.current === "error");

  const openSignIn = () => {
    setSignInError(null);
    setLinked(false);
    setSignInStep("signin");
    setPanel("signin");
  };

  // Main's publish, once the account is known.
  const publish = async (id: number, account: Account) => {
    setPublishMeta(workspaceId, id, "account", account.email.split("@")[0]!);
    const ended = await runPublish(workspaceId, id);
    if (ended === "done") {
      void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.all });
      // A new version of one of the account's sites, or a new site.
      void queryClient.invalidateQueries({ queryKey: queryKeys.published.sites });
    }
    // Turned off for this user, or signed out of the account it was on for.
    const refused = usePublishStore.getState().runs[workspaceId]?.failure?.kind === "PUBLISH_DISABLED";
    if (refused || ended === "signed-out") void queryClient.invalidateQueries({ queryKey: queryKeys.features });
    // The stored token died; main already dropped it. The run's SIGNED_OUT
    // failure takes the panel to sign-in (below).
    if (ended === "signed-out") queryClient.setQueryData(queryKeys.account, null);
  };

  // Checks the account, then publishes or asks to sign in. Asked on every
  // run: a sign-in that finished after a reload, or a server that was down
  // at launch, changes the answer.
  const start = async () => {
    if (publishing()) return;
    const id = beginPublish(workspaceId, site());
    const result = await refetchAccount();
    if (!isCurrentRun(workspaceId, id)) return;
    // By status: a failed refetch keeps the last account it loaded.
    if (result.isError) {
      const code = result.error instanceof AccountRequestError ? result.error.code : "";
      failPublish(workspaceId, id, { kind: "SERVER_ERROR", message: problem(code) });
    } else if (result.data) {
      void publish(id, result.data);
    } else {
      failPublish(workspaceId, id, { kind: "SIGNED_OUT", message: "Not signed in" });
    }
  };

  const askAgent = () => {
    const failed = usePublishStore.getState().runs[workspaceId];
    if (!failed?.failure || failed.sentToClaude) return;
    const { name } = failed.site;
    setSentToAgent(workspaceId, failed.id, true);
    sendToChat
      .send({
        prompt: fixBuildPrompt(name, failed.failure.detail ?? failed.failure.message),
        title: `Fix the build error in ${name}`,
        model: composer.selectedModelId,
        effort: composer.effort,
        target: { workspaceId, conversationId: null },
      })
      .catch((error) => {
        console.error("Couldn't send the build error to the agent:", error);
        setSentToAgent(workspaceId, failed.id, false);
      });
  };

  // Ends the browser flow main is waiting on, if there is one.
  const abandonSignIn = () => {
    if (signInStepRef.current === "waiting") cancelSignInMutation.mutate();
  };

  const signIn = () => {
    // aria-disabled, not disabled, while waiting: the button keeps focus.
    if (!canAct()) return;
    clear();
    setSignInError(null);
    setSignInStep("waiting");
    signInMutation.mutate(undefined, {
      onSuccess: (account) => {
        if (panelRef.current !== "signin" || signInStepRef.current !== "waiting") {
          // Cancelled as the token was being saved: signed in after all, so
          // don't keep offering sign-in. Closed meanwhile: stay closed. Either
          // way, don't publish.
          if (panelRef.current === "signin") close();
          return;
        }
        setLinked(true);
        later(LINKED_BEAT_MS, () => {
          if (panelRef.current !== "signin") return;
          setLinked(false);
          setPanel("publish");
          void publish(beginPublish(workspaceId, site()), account);
        });
      },
      onError: (error) => {
        if (error.code === "CANCELLED") return;
        if (panelRef.current === "signin" && signInStepRef.current === "waiting") {
          setSignInError(problem(error.code));
          setAttempt((n) => n + 1);
          setSignInStep("error");
        }
      },
    });
  };

  const backToSignIn = () => {
    if (signInStepRef.current !== "waiting") return;
    clear();
    abandonSignIn();
    setLinked(false);
    setSignInError(null);
    setSignInStep("signin");
  };

  const close = () => {
    if (!canClose()) return;
    clear();
    if (panelRef.current === "signin") abandonSignIn();
    // A site that went live is done with: next time starts from the confirm
    // view. A failure stays, with its way forward, until it's tried again.
    // Nor does one the server refused: Publish isn't on for this user, so
    // there's nothing to try again, and the button goes once it's closed.
    const ended = usePublishStore.getState().runs[workspaceId];
    if (ended?.step === "done" || ended?.failure?.kind === "PUBLISH_DISABLED") clearPublish(workspaceId);
    setLinked(false);
    setPanel(null);
  };

  const onPublishClick = () => {
    if (panelRef.current) return close();
    setPanel("publish");
  };

  // Keyboard focus stays on the sign-in panel's button: Cancel and the
  // Connected beat take the control focus was on away, and the dialog itself
  // has no visible focus.
  useEffect(() => {
    if (panelRef.current !== "signin") return;
    const focused = document.activeElement;
    if (!focused || focused === document.body || focused.getAttribute("role") === "dialog") {
      signInButton.current?.focus();
    }
  }, [panel, signInStep, linked]);

  const running = isRunning(run);

  // Stalled: running, and nothing heard for STALLED_MS. Set only when it
  // changes: this runs after every word from the run, and a set from an
  // effect, even to the value it has, can leave React with an update still to
  // do. Fifty renders in a row that end that way (a burst of events from
  // main) and React takes them for a loop: "Maximum update depth exceeded",
  // thrown into the store's change.
  const heardAt = run && running ? run.heardAt : undefined;
  useEffect(() => {
    const left = heardAt === undefined ? Infinity : heardAt + STALLED_MS - Date.now();
    if (stalledRef.current !== (left <= 0)) setStalled(left <= 0);
    if (left <= 0 || left === Infinity) return;
    const timer = setTimeout(() => setStalled(true), left);
    return () => clearTimeout(timer);
  }, [heardAt]);

  // Signed out, by this button's run or one an earlier mount of it started:
  // back to the confirm view, and on to sign-in if the panel's open. Before
  // paint, so the failure never shows.
  useLayoutEffect(() => {
    if (run?.failure?.kind !== "SIGNED_OUT") return;
    clearPublish(workspaceId);
    if (panelRef.current === "publish") openSignIn();
  }, [run]);

  // Publishing launches behind a server flag: until it's on for this user
  // (or while that can't be told) there's no button, and no sign-in, which
  // lives in its panel. Only once the button is at rest, so a run under way
  // finishes, and an open panel (a "Publishing isn't available yet." failure
  // among them) stays up until it's closed.
  if (features?.publish !== true && panel === null && !running) return null;
  const mode: ButtonMode = !run ? "idle" : run.step === "done" ? "live" : run.failure ? "idle" : "running";
  const state: PublishState = run ?? { site: site(), step: "confirm", meta: {}, log: [] };
  const busy = signInStep === "waiting";
  const shown = panel !== null && !hidden;

  return (
    <PopoverPrimitive.Root
      open={shown}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      modal
    >
      <PopoverPrimitive.Anchor asChild>
        <PublishTitlebarButton
          ref={publishButton}
          mode={mode}
          state={run}
          onClick={onPublishClick}
          pressed={panel === "publish"}
        />
      </PopoverPrimitive.Anchor>

      {/* Catches clicks outside the panel. Radix's modal turns off pointer
          events on the page, but the canvas's frames turn theirs back on, so a
          click could land in a frame and take focus. A click here is an outside
          click to Radix (closes, unless busy). */}
      {shown &&
        createPortal(
          <div data-publish-overlay className="pointer-events-auto fixed inset-0 z-[105]" aria-hidden />,
          document.body,
        )}

      <AnimatePresence initial={false}>
        {shown && (
          <PopoverPrimitive.Portal forceMount>
            <PopoverPrimitive.Content
              forceMount
              asChild
              side="bottom"
              align="end"
              sideOffset={8}
              {...(panel === "signin"
                ? { "aria-labelledby": "publish-handshake-title" }
                : { "aria-label": state.step === "done" ? `${state.site.name} is live` : `Publish ${state.site.name}` })}
              onOpenAutoFocus={(e) => {
                e.preventDefault();
                const content = e.currentTarget as HTMLElement | null;
                if (panelRef.current === "signin") signInButton.current?.focus();
                else (content?.querySelector<HTMLElement>("[data-autofocus]") ?? content)?.focus();
              }}
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                publishButton.current?.focus();
              }}
              onEscapeKeyDown={(e) => {
                // Read live: a panel animating out keeps this handler.
                if (panelRef.current === "signin" && signInStepRef.current === "waiting" && !linkedRef.current) {
                  e.preventDefault();
                  backToSignIn();
                } else if (!canDismiss()) e.preventDefault();
              }}
              onPointerDownOutside={(e) => {
                if (!canDismiss()) {
                  e.preventDefault();
                  return;
                }
                // A second click of a double-click on Publish keeps the panel.
                const { clientX: x, clientY: y } = e.detail.originalEvent;
                const r = publishButton.current?.getBoundingClientRect();
                if (r && r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) e.preventDefault();
              }}
            >
              <motion.div
                // Above the See Code panel (z-[100]), below its copy menu (z-[200]).
                className="relative z-[110] outline-none"
                style={{ transformOrigin: "var(--radix-popover-content-transform-origin)" }}
                initial={{ opacity: 0, scale: reduce ? 1 : 0.97, y: reduce ? 0 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: reduce ? 1 : 0.98, transition: EXIT }}
                transition={SPRING}
              >
                <CoversCanvas />
                {panel === "publish" ? (
                  <PublishPanel
                    state={state}
                    actions={{
                      onPublish: () => {
                        track("publish_clicked", { workspace_id: workspaceId });
                        void start();
                      },
                      onRetry: () => void start(),
                      onAskClaude: askAgent,
                      onCopyLink: () => track("publish_link_copied", { workspace_id: workspaceId }),
                    }}
                    closable={running && stalled}
                    onClose={close}
                  />
                ) : (
                  <div className="relative flex w-[320px] flex-col items-start rounded-[14px] border border-[#2d2d2d] bg-(--ad-popover) p-5 text-left antialiased shadow-[0_24px_80px_-20px_rgba(0,0,0,0.8)] light:border-transparent light:shadow-(--ad-popover-shadow)">
                    <button
                      type="button"
                      aria-label="Close"
                      onClick={close}
                      className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-md text-(--ad-text-4) transition-colors hover:bg-(--ad-w-06) hover:text-(--ad-text-2)"
                    >
                      <X size={14} />
                    </button>

                    <img src={antidrawIcon} alt="Antidraw" className="h-7 w-7" />

                    <h2 id="publish-handshake-title" className="mt-3 text-[14px] font-medium tracking-[-0.01em] text-(--ad-text-strong)">
                      Sign in to publish
                    </h2>
                    <p className="mt-1 text-[12px] leading-[1.45] text-(--ad-text-dim)">
                      {busy
                        ? "Finish signing in with Google in your browser. We'll publish right after."
                        : `Once you're signed in, ${workspaceName} goes live on a link you can share.`}
                    </p>

                    <GoogleSignInButton
                      ref={signInButton}
                      status={linked ? "connected" : busy ? "waiting" : "idle"}
                      label={signInStep === "error" ? "Try again" : undefined}
                      onClick={signIn}
                      className="mt-4"
                    />

                    {/* Announced: what the button now shows. The page behind is hidden from
                        assistive tech while the panel is open, so this lives in the panel. */}
                    <span role="status" className="sr-only">
                      {linked ? "Signed in" : busy ? "Waiting for Google sign-in in your browser" : ""}
                    </span>

                    {/* only shown when there's something to say */}
                    {(busy || signInStep === "error") && (
                      <div className="mt-2.5 flex min-h-4 items-center text-[12px]">
                        {busy ? (
                          <button
                            type="button"
                            onClick={backToSignIn}
                            disabled={linked}
                            className="text-(--ad-text-4) transition-colors hover:text-(--ad-text-2) disabled:opacity-0"
                          >
                            Cancel
                          </button>
                        ) : (
                          // Keyed by attempt, so the same message is announced again.
                          <span key={attempt} role="alert" className="leading-[1.5]" style={{ color: RED }}>
                            {signInError}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            </PopoverPrimitive.Content>
          </PopoverPrimitive.Portal>
        )}
      </AnimatePresence>
    </PopoverPrimitive.Root>
  );
};
