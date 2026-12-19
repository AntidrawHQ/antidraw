import { useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import type { Message } from "@/main/api";
import { cn } from "@/renderer/lib/utils";
import { SMOOTH, collapseHeight } from "@/renderer/lib/motion";
import type { DeckRow } from "@/renderer/lib/use-queue-deck";
import { useCancelQueuedMessage } from "@/renderer/lib/claude-code-ops";
import { splitTagged } from "@/renderer/inspector/tags";
import { splitComments } from "@/shared/utils/canvas-comments";
import { splitEdits } from "@/shared/utils/canvas-edits";

// Messages sent mid-turn, waiting on the CLI, at the end of the transcript.
// Built from the QueueGhostWithSelection design: square hairline
// container hugging the right edge, centered "Queued Messages" title,
// right-aligned dimmed bubbles with the × inside. A row leaves by collapsing
// its measured height — up when accepted (the transcript takes it), right
// when cancelled.

// As the user wrote it: elements tagged on the canvas lead with a count, and
// comments and design edits sent from the canvas read as their texts.
const promptText = (message: Message) => {
  const content =
    message.sdkMessage.type === "user" ? message.sdkMessage.message.content : "";
  const text =
    typeof content === "string"
      ? content
      : content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
  const edited = splitEdits(text);
  if (edited) {
    const changes = edited.edits.flatMap((e) => e.changes);
    return `${changes.length === 1 ? "1 design change" : `${changes.length} design changes`} · ${changes.join(" · ")}`;
  }
  const commented = splitComments(text);
  if (commented) {
    const n = commented.comments.length;
    return `${n === 1 ? "1 comment" : `${n} comments`} · ${commented.comments.map((c) => c.text).join(" · ")}`;
  }
  const { tags, text: written } = splitTagged(text);
  return tags.length ? `${tags.length === 1 ? "1 element" : `${tags.length} elements`} · ${written}` : written;
};

type QueuedRowProps = {
  row: DeckRow;
  cancelling: boolean;
  onCancel: () => void;
};

const QueuedRow = ({ row, cancelling, onCancel }: QueuedRowProps) => {
  const ref = useRef<HTMLDivElement>(null);
  // In the same commit that applies the leaving classes, so the height and
  // the fade/translate run together. A row can come back mid-exit (a refetch
  // drops an optimistic bubble the send then restores) and React reuses this
  // node, so the pinned height is released when it stops leaving.
  useLayoutEffect(() => {
    if (row.leaving) collapseHeight(ref.current);
    else if (ref.current) ref.current.style.height = "";
  }, [row.leaving]);

  return (
    <div
      ref={ref}
      className={cn(
        "overflow-hidden transition-[height,opacity]",
        SMOOTH,
        row.leaving && "opacity-0",
      )}
    >
      <div
        className={cn(
          "flex justify-end py-0.5 transition-transform animate-in fade-in slide-in-from-bottom-2",
          SMOOTH,
          row.leaving === "accepted" && "-translate-y-3",
          row.leaving === "cancelled" && "translate-x-8",
        )}
      >
        {/* Dimmed against sent messages (--ad-bubble / --ad-text-2):
            same bubble, lower opacity, quieter text. */}
        <div className="relative max-w-full rounded-lg bg-(--ad-bubble) py-1.5 pl-2.5 pr-8 opacity-70 transition-colors duration-200">
          {/* Clamped, and wrapped anywhere: a pasted log stays a short
              preview. The full text shows once the transcript takes it. */}
          <p className="line-clamp-3 text-[13px] leading-snug text-(--ad-text-2) [overflow-wrap:anywhere]">
            {promptText(row.message)}
          </p>
          <button
            type="button"
            aria-label="Cancel queued message"
            title="Cancel queued message"
            // The CLI decides whether a cancel lands, and that answer has no
            // time bound — the row stays until it comes back.
            disabled={cancelling || row.leaving !== undefined}
            onClick={onCancel}
            className="absolute right-1 top-1 rounded-md p-1 text-(--ad-text-3) transition-colors duration-200 hover:bg-(--ad-w-06) hover:text-(--ad-text-2) disabled:pointer-events-none disabled:opacity-50"
          >
            <X className="size-3" />
          </button>
        </div>
      </div>
    </div>
  );
};

type QueuedMessagesDeckProps = {
  conversationId: string;
  rows: DeckRow[];
};

export const QueuedMessagesDeck = ({
  conversationId,
  rows,
}: QueuedMessagesDeckProps) => {
  const cancelQueued = useCancelQueuedMessage();

  if (rows.length === 0) return null;

  return (
    <div className="pt-2">
      {/* Hugs the right edge like the user bubbles it holds, instead of
          spanning the panel. */}
      <div className="ml-auto w-fit min-w-[240px] max-w-[85%] border border-[#2d2d2d] light:border-(--ad-line) p-2 transition-colors duration-200">
        <div className="mb-1 text-center">
          <span className="text-[13px] font-medium text-(--ad-text-4)">
            Queued Messages
          </span>
        </div>
        <div>
          {rows.map((row) => (
            <QueuedRow
              key={row.message.id}
              row={row}
              // Only the row whose cancel is in flight waits on it; the
              // mutation is shared by every row.
              cancelling={
                cancelQueued.isPending &&
                cancelQueued.variables?.userMessageId === row.message.id
              }
              onCancel={() =>
                cancelQueued.mutate({
                  conversationId,
                  userMessageId: row.message.id,
                })
              }
            />
          ))}
        </div>
      </div>
    </div>
  );
};
