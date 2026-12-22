import { useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import ClaudeIcon from "./ClaudeIcon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/renderer/components/ui/popover";
import {
  Command,
  CommandItem,
  CommandList,
} from "@/renderer/components/ui/command";
import { cn } from "@/renderer/lib/utils";
import { useTheme } from "@/renderer/lib/theme";
import {
  DEFAULT_MODELS,
  matchesModel,
  type ModelInfo,
} from "./modelPickerShared";

export { DEFAULT_MODELS };
export type { ModelInfo };

type ModelPickerProps = {
  models?: ModelInfo[];
  /** Controlled selected model id (matched against `value` or `resolvedModel`). */
  value?: string;
  /** Uncontrolled initial model id (defaults to the first model). */
  defaultValue?: string;
  onChange?: (value: string, model: ModelInfo) => void;
  disabled?: boolean;
  className?: string;
  /** Overrides the dropdown surface (bg/border). */
  menuClassName?: string;
  /** Popover alignment against the trigger. */
  align?: "start" | "center" | "end";
};

export default function ModelPicker({
  models = DEFAULT_MODELS,
  value,
  defaultValue,
  onChange,
  disabled = false,
  className,
  menuClassName,
  align = "start",
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const theme = useTheme();
  const commandRef = useRef<HTMLDivElement>(null);
  const [internalValue, setInternalValue] = useState(
    defaultValue ?? models[0]?.value
  );

  const selectedId = value ?? internalValue;
  const selected = models.find((m) => matchesModel(m, selectedId)) ?? models[0];

  const handleSelect = (model: ModelInfo) => {
    if (value === undefined) setInternalValue(model.value);
    onChange?.(model.value, model);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          // Keeps its own click from bubbling to the composer's focus handler.
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "flex min-w-0 max-w-[200px] items-center gap-2 rounded-lg border-none bg-(--ad-w-06) light:bg-transparent light:ring-1 light:ring-[#EFEFEF] light:ring-inset px-2.5 py-1 text-sm font-medium text-(--ad-text-2) transition-colors hover:bg-(--ad-w-10) disabled:pointer-events-none disabled:opacity-50",
            className
          )}
        >
          <ClaudeIcon size={14} className="shrink-0 text-[#e09076] light:text-(--ad-claude)" />
          <span className="flex-1 truncate text-left">
            {selected?.resolvedModel ?? selected?.value ?? "Select model"}
          </span>
          {open ? (
            <ChevronUp className="h-3 w-3 shrink-0 text-(--ad-text-4)" />
          ) : (
            <ChevronDown className="h-3 w-3 shrink-0 text-(--ad-text-4)" />
          )}
        </button>
      </PopoverTrigger>

      {/* antidraw's menu surface: the popover card (--ad-popover), a #2d2d2d
          border, rounded-lg, shadow-lg (in light, borderless on the popover
          shadow). Scoped `dark` in the dark theme + explicit colors so it
          holds up once portaled out of the composer's dark wrapper. */}
      <PopoverContent
        align={align}
        sideOffset={8}
        onClick={(e) => e.stopPropagation()}
        // Keep Radix from auto-focusing the first focusable, but move focus
        // onto the cmdk root so arrow keys / Enter / typeahead reach it.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          commandRef.current?.focus();
        }}
        className={cn(
          // `outline-none` (here and on descendants) suppresses the browser's
          // white focus-visible ring now that focus moves into the menu for
          // keyboard navigation.
          theme === "dark" && "dark",
          "w-[280px] overflow-hidden rounded-lg border border-[#2d2d2d] light:border-transparent bg-(--ad-popover) p-1.5 shadow-lg light:shadow-(--ad-popover-shadow) outline-none **:outline-none",
          menuClassName
        )}
      >
        <Command
          ref={commandRef}
          tabIndex={-1}
          defaultValue={selected?.value}
          className="outline-none"
        >
          <CommandList className="max-h-[340px] [&_[cmdk-list-sizer]]:space-y-0.5">
            {models.map((model) => {
              const isActive = matchesModel(model, selectedId);
              return (
                <CommandItem
                  key={model.value}
                  value={model.value}
                  keywords={[model.displayName]}
                  onSelect={() => handleSelect(model)}
                  className="group flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left"
                >
                  <ClaudeIcon
                    size={14}
                    className="mt-0.5 shrink-0 text-(--ad-claude)"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-sm font-medium leading-tight text-(--ad-text-2)">
                      {model.displayName}
                    </span>
                    <span className="text-xs leading-snug text-(--ad-text-4) group-data-[selected=true]:text-(--ad-text-3)">
                      {model.description}
                    </span>
                  </div>
                  {isActive && (
                    <Check className="mt-0.5 h-3 w-3 shrink-0 text-(--ad-text-3)" />
                  )}
                </CommandItem>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
