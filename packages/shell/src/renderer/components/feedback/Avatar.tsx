import photo from "./akash.png";
import { cn } from "@/renderer/lib/utils";

/** Akash's photo in a circle, zoomed in on the face so it reads when small. */
export function Avatar({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "block size-8 shrink-0 overflow-hidden rounded-full bg-white/[0.08]",
        className,
      )}
    >
      {/* No alt text: the name is always beside it */}
      <img
        src={photo}
        alt=""
        draggable={false}
        className="size-full origin-[44%_46%] scale-150 object-cover"
      />
    </span>
  );
}
