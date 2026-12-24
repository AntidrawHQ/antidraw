import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { cn } from "@/renderer/lib/utils";
import { FOCUS } from "./use-feedback";
import type { useFeedback } from "./use-feedback";
import { CoversCanvas } from "@/renderer/lib/thumbnail";

type Feedback = ReturnType<typeof useFeedback>;

// The titlebar drags the window; what's clicked in it doesn't.
const NO_DRAG = { WebkitAppRegion: "no-drag" } as CSSProperties;

/** The titlebar button and the panel under it. */
export function FeedbackPopover({
  feedback,
  className,
  children,
}: {
  feedback: Feedback;
  className?: string;
  children: ReactNode;
}) {
  const { open, rootRef, triggerRef, panelRef, toggle, onRootKeyDown } = feedback;
  return (
    <div ref={rootRef} onKeyDown={onRootKeyDown} className="relative" style={NO_DRAG}>
      <TitlebarButton ref={triggerRef} open={open} onClick={toggle} aria-haspopup="dialog" />
      {open && (
        <div
          ref={panelRef}
          role="dialog"
          tabIndex={-1}
          aria-label="Send feedback"
          className={cn(
            "absolute top-full right-0 z-[110] mt-2 w-[min(320px,calc(100vw-16px))] origin-top-right animate-in overflow-hidden rounded-[14px] border border-[#2d2d2d] bg-(--ad-popover) text-left shadow-[0_24px_80px_-20px_rgba(0,0,0,0.8)] outline-none duration-[180ms] ease-[cubic-bezier(0.23,1,0.32,1)] [color-scheme:dark] fade-in zoom-in-97 slide-in-from-top-1 motion-reduce:animate-none",
            "light:border-transparent light:shadow-(--ad-popover-shadow) light:[color-scheme:light]",
            className,
          )}
        >
          <CoversCanvas />
          {children}
        </div>
      )}
    </div>
  );
}

/** The field, wired up. The panel gives it its size and surface. */
export function FeedbackField({
  feedback,
  id,
  className,
  ...props
}: { feedback: Feedback } & Pick<ComponentProps<"textarea">, "id" | "className" | "placeholder">) {
  const { inputRef, message, status, edit, onInputKeyDown } = feedback;
  return (
    <textarea
      ref={inputRef}
      value={message}
      onChange={(event) => edit(event.target.value)}
      onKeyDown={onInputKeyDown}
      readOnly={status === "sending"}
      id={id}
      // With an id, a visible <label> names it.
      aria-label={id ? undefined : "Your feedback"}
      className={cn(
        "block field-sizing-content max-h-[200px] min-h-[76px] w-full resize-none bg-transparent text-[13px] leading-[20px] text-(--ad-text-0) outline-none placeholder:text-(--ad-text-4)",
        className,
      )}
      {...props}
    />
  );
}

/** Where to reply. Optional, and it says so: feedback is welcome without it. */
export function EmailField({
  id,
  value,
  onChange,
  readOnly,
  placeholder = "Email, if you want a reply",
  className,
}: {
  /** For a visible <label>. Without one, the placeholder names the field. */
  id?: string;
  value: string;
  onChange: (email: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  className?: string;
}) {
  return (
    <input
      type="email"
      name="email"
      autoComplete="email"
      spellCheck={false}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      readOnly={readOnly}
      id={id}
      aria-label={id ? undefined : `${placeholder.replace(" (optional)", "")} (optional)`}
      placeholder={placeholder}
      className={cn(
        "min-w-0 flex-1 bg-transparent text-[13px] text-(--ad-text-0) outline-none placeholder:text-(--ad-text-4)",
        className,
      )}
    />
  );
}

export function SendButton({ feedback, className }: { feedback: Feedback; className?: string }) {
  return (
    <button
      type="submit"
      disabled={!feedback.canSend}
      className={cn(
        "flex h-[26px] items-center justify-center rounded-lg bg-(--ad-publish) px-2.5 text-[12px] font-medium text-(--ad-publish-fg) transition-colors hover:bg-white disabled:pointer-events-none disabled:bg-(--ad-w-08) disabled:text-(--ad-text-4) light:hover:bg-[#2B77C3]",
        FOCUS,
        className,
      )}
    >
      {feedback.status === "sending" ? "Sending…" : "Send"}
    </button>
  );
}

/** Takes the form's place once the message is sent. */
export function SentNote({ feedback, className }: { feedback: Feedback; className?: string }) {
  return (
    <div
      role="status"
      className={cn(
        "flex animate-in flex-col items-center justify-center text-[13px] duration-200 fade-in motion-reduce:animate-none",
        className,
      )}
    >
      <p className="font-medium text-(--ad-text-strong)">Got it, thank you!</p>
      <button
        type="button"
        onClick={feedback.startOver}
        className={cn(
          "mt-0.5 rounded-md px-1.5 py-0.5 text-[12px] text-(--ad-text-4) transition-colors hover:text-(--ad-text-0)",
          FOCUS,
        )}
      >
        Send another
      </button>
    </div>
  );
}

/** The titlebar's button, styled as "Set up MCP server" is. */
export function TitlebarButton({
  open,
  className,
  ...props
}: ComponentProps<"button"> & { open: boolean }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      className={cn(
        "flex h-[26px] items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors",
        open
          ? "bg-(--ad-w-12) text-(--ad-text-0)"
          : "bg-(--ad-w-06) text-(--ad-text-3) hover:bg-(--ad-w-10) hover:text-(--ad-text-0)",
        FOCUS,
        className,
      )}
      {...props}
    >
      <PinIcon className="size-3.5" />
      Feedback
    </button>
  );
}

export function ErrorLine({ className }: { className?: string }) {
  return (
    <p
      role="alert"
      className={cn(
        "text-[12px] leading-[1.5] text-[oklch(0.704_0.191_22.216)] light:text-(--ad-danger)",
        className,
      )}
    >
      That didn’t send. Your message is still here, so try again.
    </p>
  );
}

export function PinIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M8 2a6 6 0 1 1 0 12H2.75a.75.75 0 0 1-.75-.75V8a6 6 0 0 1 6-6Z" />
    </svg>
  );
}

export function XLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}
