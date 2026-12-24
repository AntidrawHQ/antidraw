import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";

export const X_HANDLE = "buriedstupidity";
export const X_URL = `https://x.com/${X_HANDLE}`;

export const FOCUS =
  "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60 light:focus-visible:outline-(--ad-focus)";

export interface FeedbackProps {
  /**
   * Deliver the message, with an email to reply to if they left one. Throw or
   * reject to show the "didn't send" state.
   */
  onSend: (message: string, email?: string) => void | Promise<void>;
  defaultOpen?: boolean;
}

type Status = "idle" | "sending" | "sent" | "error";

/** The feedback panel's state: opening and closing, the draft, and sending it. */
export function useFeedback({
  onSend,
  defaultOpen = false,
  onSent,
}: FeedbackProps & { onSent?: (message: string) => void }) {
  const [open, setOpen] = useState(defaultOpen);
  const [message, setMessage] = useState("");
  // Kept after sending, so a second message doesn't ask for it again.
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>("idle");

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const canSend = message.trim().length > 0 && status !== "sending";

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
  }, [open]);

  // After the next paint: the field, or the panel when the field is gone, so
  // Escape keeps working.
  const focusPanel = () =>
    requestAnimationFrame(() => (inputRef.current ?? panelRef.current)?.focus());

  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const toggle = () => {
    if (open) return close();
    // An unsent draft survives closing; a sent one starts fresh.
    if (status === "sent") setStatus("idle");
    setOpen(true);
    focusPanel();
  };

  const startOver = () => {
    setStatus("idle");
    focusPanel();
  };

  const edit = (next: string) => {
    setMessage(next);
    if (status !== "sending") setStatus("idle");
  };

  const send = async () => {
    if (!canSend) return;
    const text = message.trim();
    setStatus("sending");
    try {
      await onSend(text, email.trim() || undefined);
      setMessage("");
      setStatus("sent");
      onSent?.(text);
      focusPanel();
    } catch {
      setStatus("error");
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void send();
  };

  const onRootKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };

  // As in the app's chat and comment boxes: Enter sends, Shift+Enter breaks the line.
  // Through the form, so the browser checks the email first.
  const onInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (canSend) event.currentTarget.form?.requestSubmit();
  };

  return {
    open,
    message,
    email,
    setEmail,
    status,
    canSend,
    rootRef,
    triggerRef,
    panelRef,
    inputRef,
    close,
    toggle,
    startOver,
    edit,
    focusPanel,
    onSubmit,
    onRootKeyDown,
    onInputKeyDown,
  };
}
