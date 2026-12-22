import type { CSSProperties } from "react";
import { DropdownMenu } from "radix-ui";
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { MENU, Svg, ic, menuItem } from "@/renderer/dashboard/kit";
import { setThemeSource, useTheme, useThemeSource, type ThemeSource } from "@/renderer/lib/theme";
import { cn } from "@/renderer/lib/utils";

const NO_DRAG = { WebkitAppRegion: "no-drag" } as CSSProperties;

const SOURCES: { source: ThemeSource; label: string; Icon: LucideIcon }[] = [
  { source: "system", label: "Match system", Icon: Monitor },
  { source: "light", label: "Light", Icon: Sun },
  { source: "dark", label: "Dark", Icon: Moon },
];

const ITEM = cn(
  menuItem,
  "cursor-default gap-2 text-(--ad-text-hover) outline-none select-none data-[highlighted]:bg-(--ad-tab-on)",
);

// The titlebar's theme picker, on the Dashboard tab: Antidraw Light, dark,
// or the Mac's (lib/theme.ts). At the titlebar's button size, 26px.
export const ThemeMenu = () => {
  const source = useThemeSource();
  const theme = useTheme();
  const Icon = theme === "light" ? Sun : Moon;

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label="Theme"
        title="Theme"
        style={NO_DRAG}
        className="grid size-[26px] shrink-0 place-items-center rounded-[8px] text-(--ad-tab-text) outline-none hover:bg-(--ad-tab-hover) hover:text-(--ad-text-hover) focus-visible:bg-(--ad-tab-hover) data-[state=open]:bg-(--ad-tab-hover) data-[state=open]:text-(--ad-text-hover)"
      >
        <Icon size={15} strokeWidth={1.8} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className={cn("z-50 w-44 font-sans antialiased", MENU)}>
          <DropdownMenu.RadioGroup value={source} onValueChange={(s) => setThemeSource(s as ThemeSource)}>
            {SOURCES.map(({ source: s, label, Icon: ItemIcon }) => (
              <DropdownMenu.RadioItem key={s} value={s} className={ITEM}>
                <ItemIcon size={14} strokeWidth={1.8} className="shrink-0 text-(--ad-text-muted)" />
                <span className="flex-1">{label}</span>
                <DropdownMenu.ItemIndicator>
                  <Svg size={14} sw={2}>
                    {ic.check}
                  </Svg>
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};
