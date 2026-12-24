import { cn } from "@/renderer/lib/utils";
import { Avatar } from "./feedback/Avatar";
import {
  EmailField,
  ErrorLine,
  FeedbackField,
  FeedbackPopover,
  SendButton,
  SentNote,
  XLogo,
} from "./feedback/parts";
import { FOCUS, useFeedback, X_URL } from "./feedback/use-feedback";
import type { FeedbackProps } from "./feedback/use-feedback";

// Raised off the panel in dark. In light, the app's fields: grey, no outline
// until they have focus.
const FIELD =
  "rounded-[10px] bg-(--ad-w-05) px-3 ring-1 ring-(--ad-hair-15) ring-inset transition-shadow light:bg-[#F5F5F5] light:ring-transparent";

/** A hello, then the ask, set like the Publish panel. Send is the one button; X is the quiet way. */
export function FeedbackButtonHeadline(props: FeedbackProps) {
  const feedback = useFeedback(props);

  return (
    <FeedbackPopover feedback={feedback} className="p-5">
      <Avatar className="mb-2.5 size-6" />
      {/* The same size as the text under it: weight and color set it apart. */}
      <h2 className="text-[13px] leading-[1.6] font-medium text-(--ad-text-strong)">
        Hey, Akash here.
      </h2>
      <p className="mt-1 text-[13px] leading-[1.6] text-pretty text-(--ad-text-4)">
        Thank you for using Antidraw. I want to make it the best place to do real-world design and
        prototyping using agents. I know we’re a long way from there, but we’ll get there, and I’ll
        need your help.
      </p>
      <p className="mt-3 text-[13px] leading-[1.6] font-medium text-(--ad-text-strong)">
        What should I fix / add next?
      </p>
      <p className="mt-1 text-[13px] leading-[1.6] text-pretty text-(--ad-text-4)">
        Tell me what’s broken, what you wish it did, or anything else you’d like me to know.
      </p>

      {feedback.status === "sent" ? (
        <SentNote
          feedback={feedback}
          className="mt-4 min-h-[192px] rounded-[10px] bg-(--ad-w-04)"
        />
      ) : (
        <form onSubmit={feedback.onSubmit} className="mt-4">
          <FeedbackField
            feedback={feedback}
            placeholder="Tell me anything…"
            className={cn(
              FIELD,
              "min-h-[96px] py-2.5 focus:ring-white/40 light:focus:ring-(--ad-focus)",
            )}
          />
          <div
            className={cn(
              FIELD,
              "mt-2 flex h-9 focus-within:ring-white/40 light:focus-within:ring-(--ad-focus)",
            )}
          >
            <EmailField
              value={feedback.email}
              onChange={feedback.setEmail}
              readOnly={feedback.status === "sending"}
              placeholder="Email, so I can get back to you (optional)"
            />
          </div>
          {feedback.status === "error" && <ErrorLine className="mt-2.5" />}
          <div className="mt-4 flex items-center justify-between">
            <a
              href={X_URL}
              target="_blank"
              rel="noreferrer"
              className={cn(
                // Pulled out by its padding: the logo sits on the panel's left edge.
                "-ml-2.5 flex h-9 items-center gap-2 rounded-[10px] px-2.5 text-[13px] font-medium text-(--ad-text-4) transition-colors hover:bg-(--ad-w-06) hover:text-(--ad-text-0)",
                FOCUS,
              )}
            >
              <XLogo className="size-3" />
              DM me on X
            </a>
            <SendButton
              feedback={feedback}
              className="h-9 min-w-[84px] rounded-[10px] text-[13px]"
            />
          </div>
        </form>
      )}
    </FeedbackPopover>
  );
}
