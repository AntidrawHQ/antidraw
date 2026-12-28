import { useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { ContextMenu, DropdownMenu } from "radix-ui";
import { cn } from "@/renderer/lib/utils";
import { MENU, Svg, ic, menuItem } from "./kit";

// A list row's menu: a right click on the row, or its ⋯, opens the same one.
// Both are Radix's, so the arrows, a typed letter, Enter and Esc work in them.

// A row of a Radix menu: lit by the pointer or the arrow keys alike.
export const ITEM = cn(
  menuItem,
  "cursor-default text-(--ad-text-hover) outline-none select-none data-[highlighted]:bg-(--ad-tab-on) data-[disabled]:pointer-events-none data-[disabled]:text-(--ad-text-muted)",
);
const DANGER = "text-(--ad-danger)";

// The keys a menu uses itself: not also those of a list its button is in.
export const MENU_KEYS = new Set(["Enter", " ", "Escape", "ArrowUp", "ArrowDown", "Home", "End"]);

// A menu is drawn in a portal, but its events still come up through the row
// it belongs to: a click in it isn't a click on the row.
const NOT_THE_ROWS = {
  onClick: (e: MouseEvent) => e.stopPropagation(),
  onDoubleClick: (e: MouseEvent) => e.stopPropagation(),
  onContextMenu: (e: MouseEvent) => e.stopPropagation(),
  onKeyDown: (e: KeyboardEvent) => MENU_KEYS.has(e.key) && e.stopPropagation(),
};

export type Action = {
  label: string;
  run: () => void;
  danger?: boolean;
  // Why it can't be done now.
  not?: string | false;
  // It puts the focus somewhere (a field it opens): it's run once the menu,
  // which keeps the focus while it's open, has closed, and the focus isn't put
  // back on the row.
  takesFocus?: boolean;
};

const Actions = ({ of: menu, actions, onRun }: { of: typeof ContextMenu | typeof DropdownMenu; actions: Action[]; onRun: (a: Action) => void }) =>
  actions.map((a) => (
    <div key={a.label}>
      {a.danger && <menu.Separator className="my-1 h-px bg-[#373737] light:bg-[#EEEEEE]" />}
      <menu.Item disabled={!!a.not} onSelect={() => onRun(a)} className={cn(ITEM, a.danger && !a.not && DANGER)}>
        <span className="min-w-0 flex-1 truncate">{a.label}</span>
        {a.not && <span className="ml-3 shrink-0 text-[12px]">{a.not}</span>}
      </menu.Item>
    </div>
  ));

// What's the same for either menu.
const useMenu = () => {
  // Picked, and waiting for the menu to have closed.
  const waiting = useRef<Action>(undefined);
  return {
    content: {
      collisionPadding: 8,
      onCloseAutoFocus: (e: Event) => {
        if (!waiting.current) return;
        e.preventDefault();
        waiting.current.run();
        waiting.current = undefined;
      },
      ...NOT_THE_ROWS,
    },
    onRun: (action: Action) => {
      if (action.takesFocus) waiting.current = action;
      else action.run();
    },
  };
};

const CONTENT = cn("z-50 w-52 overflow-y-auto font-sans antialiased", MENU);

// A row's, or a card's, ⋯ and the menu under it. There with the pointer, the keys, or while it's the selected one.
export const More = ({ actions, stop, className }: { actions: Action[]; stop: boolean; className?: string }) => {
  const menu = useMenu();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label="More"
        tabIndex={stop ? 0 : -1}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-[6px] text-(--ad-text-muted) opacity-0 outline-none group-hover:opacity-100 group-focus-visible:opacity-100 group-aria-selected:opacity-100 hover:bg-[#3D3D3D] hover:text-(--ad-text-hover) focus-visible:bg-[#3D3D3D] focus-visible:text-(--ad-text-hover) focus-visible:opacity-100 data-[state=open]:bg-[#3D3D3D] data-[state=open]:opacity-100 light:hover:bg-[#EBEBEB] light:focus-visible:bg-[#EBEBEB] light:data-[state=open]:bg-[#EBEBEB]",
          className,
        )}
      >
        <Svg size={15}>{ic.more}</Svg>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          {...menu.content}
          className={cn(CONTENT, "max-h-(--radix-dropdown-menu-content-available-height)")}
        >
          <Actions of={DropdownMenu} actions={actions} onRun={menu.onRun} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

// Around a row or a card: the menu a right click on it opens.
export const RightClickMenu = ({ actions, children }: { actions: Action[]; children: ReactNode }) => {
  const menu = useMenu();
  if (actions.length === 0) return children;
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        {/* Kept in the window: a right click can land at its edge. */}
        <ContextMenu.Content {...menu.content} className={cn(CONTENT, "max-h-(--radix-context-menu-content-available-height)")}>
          <Actions of={ContextMenu} actions={actions} onRun={menu.onRun} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
};
