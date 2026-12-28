import { Check, ChevronDown } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectTrigger, SelectValue } from "@ui-sdk/react/select";

// Which of a published site's pages is open, and a list of them to open
// another. Nothing for a site with only one.
export const PageSwitcher = ({
  pages,
  open,
  onOpen,
}: {
  pages: { id: string; name: string }[];
  open: string;
  onOpen: (page: string) => void;
}) => {
  if (pages.length < 2) return null;
  return (
    <Select
      items={pages.map(({ id, name }) => ({ value: id, label: name }))}
      value={open}
      onValueChange={(page) => page !== null && onOpen(page)}
    >
      <SelectTrigger
        aria-label="Page"
        className="flex h-[26px] max-w-[220px] min-w-0 cursor-default items-center gap-1.5 rounded-md bg-(--ad-float) pr-1.5 pl-2 text-xs font-medium text-(--ad-ink-70) shadow-[inset_0_0_0_1px_var(--ad-hair-08)] transition-colors outline-none hover:text-(--ad-ink) focus-visible:ring-1 focus-visible:ring-(--ad-focus) data-open:text-(--ad-ink)"
      >
        <SelectValue className="truncate" />
        <ChevronDown size={12} aria-hidden="true" className="shrink-0 text-(--ad-ink-40)" />
      </SelectTrigger>
      <SelectContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        container={document.body}
        className="z-50 max-h-[min(420px,var(--available-height))] max-w-[280px] min-w-[180px] origin-(--transform-origin) overflow-y-auto rounded-xl bg-(--ad-float) p-1 font-sans font-normal text-(--ad-ink) shadow-(--ad-popover-shadow) transition-[opacity,scale] duration-150 outline-none data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0 motion-reduce:transition-none"
      >
        {pages.map(({ id, name }) => (
          <SelectItem
            key={id}
            value={id}
            label={name}
            className="flex h-8 cursor-default items-center gap-3 rounded-lg px-2 text-xs text-(--ad-ink-85) outline-none data-highlighted:bg-(--ad-w-06)"
          >
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <SelectItemIndicator className="shrink-0">
              <Check size={12} aria-hidden="true" />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};
