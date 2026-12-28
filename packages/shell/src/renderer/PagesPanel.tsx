import { useState, type DragEvent } from "react";
import { defaultFilter } from "cmdk";
import { Blocks, Plus, Search, X } from "lucide-react";
import type { Page } from "@/main/api";
import { cn } from "@/renderer/lib/utils";
import { useFrameNames, useMoveFrames } from "@/renderer/lib/frame-ops";
import { useCreatePage, useDeletePage, useMovePage, usePages, useRenamePage } from "@/renderer/lib/page-ops";
import { openPageOf } from "@/shared/utils/pages";
import { More, RightClickMenu, type Action } from "@/renderer/dashboard/RowMenu";
import { rowKeys } from "@/renderer/dashboard/LocalList";
import { usePagesStore } from "@/renderer/store/pages";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { Command, CommandInput, CommandItem, CommandList } from "./components/ui/command";

// The workspace's pages, and under them the components on the one that's
// open. A click on a page opens it; on a component, goes to it.

type Frame = { name: string; page: string };

const ROW = "group flex h-7 items-center gap-2 rounded-md px-2 text-[13px] outline-none";
const ICON_BUTTON = "grid size-6 shrink-0 place-items-center rounded-md text-(--ad-text-4) hover:bg-(--ad-w-06) hover:text-(--ad-text-0) disabled:opacity-50";
const NOTE = "px-2 py-1.5 text-[12px] text-(--ad-text-4)";
// A row's ⋯, at the size of these rows. On hover only, also on the open page's.
const MORE = "size-5 [&>svg]:size-3.5";

export const PagesPanel = () => {
  const workspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  if (!workspaceId) return null;
  // Its own for each workspace: a search, or a name being typed, isn't the next one's.
  return <WorkspacePages key={workspaceId} workspaceId={workspaceId} />;
};

const WorkspacePages = ({ workspaceId }: { workspaceId: string }) => {
  const pages = usePages(workspaceId);
  const frames = useFrameNames(workspaceId);
  const picked = usePagesStore((s) => s.picked[workspaceId]);

  if (!pages.data || !frames.data) {
    return <div className={cn("p-4", NOTE)}>{pages.isError || frames.isError ? "Failed to load pages" : "Loading pages..."}</div>;
  }
  const open = openPageOf(pages.data, picked);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageList workspaceId={workspaceId} pages={pages.data} open={open} frames={frames.data} />
      <ComponentList workspaceId={workspaceId} pages={pages.data} open={open} frames={frames.data} />
    </div>
  );
};

/* ── Pages ─────────────────────────────────────────────────────────────── */

// A page being dragged, and the one it would go before (null: the end).
type Drag = { id: string; before: string | null };

const PAGE_TYPE = "application/x-antidraw-page";

// The page whose upper half, or anything above it, the pointer is on.
const pageUnder = (e: DragEvent<HTMLElement>) => {
  for (const row of e.currentTarget.querySelectorAll<HTMLElement>("[data-page]")) {
    const { top, height } = row.getBoundingClientRect();
    if (e.clientY < top + height / 2) return row.dataset.page!;
  }
  return null;
};

const PageList = ({ workspaceId, pages, open, frames }: { workspaceId: string; pages: Page[]; open: Page; frames: Frame[] }) => {
  const openPage = usePagesStore((s) => s.openPage);
  const create = useCreatePage(workspaceId);
  const rename = useRenamePage(workspaceId);
  const move = useMovePage(workspaceId);
  const remove = useDeletePage(workspaceId);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  // Where the dragged page would land, if that isn't where it is.
  const from = pages.findIndex((p) => p.id === drag?.id);
  const lands = drag && from !== -1 && drag.before !== drag.id && drag.before !== (pages[from + 1]?.id ?? null);

  const onNew = () =>
    create.mutate(undefined, {
      onSuccess: (page) => {
        openPage(workspaceId, page.id);
        setRenaming(page.id);
      },
    });

  return (
    <>
      <div className="flex shrink-0 items-center justify-between border-b border-(--ad-divider) p-2">
        <span className="flex h-6 items-center px-2.5 text-[13px] font-medium text-(--ad-text-2)">Pages</span>
        <button onClick={onNew} disabled={create.isPending} className={ICON_BUTTON} aria-label="New page" title="New page">
          <Plus className="size-4" />
        </button>
      </div>
      <div
        role="grid"
        aria-label="Pages"
        className="max-h-[45%] shrink-0 overflow-y-auto p-2"
        onKeyDown={rowKeys}
        onDragOver={(e) => {
          if (!drag) return;
          e.preventDefault();
          const before = pageUnder(e);
          if (before !== drag.before) setDrag({ ...drag, before });
        }}
        onDragLeave={(e) => {
          // Off the list, it stays where it is.
          if (drag && !e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag({ ...drag, before: drag.id });
        }}
        onDrop={(e) => {
          if (!drag) return;
          e.preventDefault();
          setDrag(null);
          if (!lands) return;
          // The open one stays open: with none picked it's the first, which
          // may now be another.
          openPage(workspaceId, open.id);
          move.mutate(drag);
        }}
      >
        {pages.map((page, i) => (
          <PageRow
            key={page.id}
            page={page}
            open={page.id === open.id}
            only={pages.length === 1}
            frames={frames.filter((f) => f.page === page.id).length}
            renaming={page.id === renaming}
            line={lands ? (drag.before === page.id ? "above" : drag.before === null && i === pages.length - 1 ? "below" : null) : null}
            dragged={page.id === drag?.id}
            onOpen={() => openPage(workspaceId, page.id)}
            onRename={() => setRenaming(page.id)}
            onRenamed={(name) => {
              setRenaming(null);
              if (name && name !== page.name) rename.mutate({ id: page.id, name });
            }}
            onDelete={() => remove.mutate(page.id)}
            onDrag={(dragging) => setDrag(dragging ? { id: page.id, before: page.id } : null)}
          />
        ))}
      </div>
    </>
  );
};

const PageRow = ({
  page,
  open,
  only,
  frames,
  renaming,
  line,
  dragged,
  onOpen,
  onRename,
  onRenamed,
  onDelete,
  onDrag,
}: {
  page: Page;
  open: boolean;
  // The workspace's one page.
  only: boolean;
  // How many it has.
  frames: number;
  renaming: boolean;
  // A dragged page would land here.
  line: "above" | "below" | null;
  dragged: boolean;
  onOpen: () => void;
  onRename: () => void;
  // Without a name: left as it was.
  onRenamed: (name?: string) => void;
  onDelete: () => void;
  onDrag: (dragging: boolean) => void;
}) => {
  const actions: Action[] = [
    { label: "Rename", run: onRename, takesFocus: true },
    { label: "Delete", run: onDelete, danger: true, not: only ? "Only page" : frames > 0 && "Has components" },
  ];
  return (
    <RightClickMenu actions={actions}>
      <div
        role="row"
        aria-current={open ? "page" : undefined}
        data-page={page.id}
        // The list is one stop for Tab, at the open page (rowKeys).
        tabIndex={open ? 0 : -1}
        // Not while its name is typed: a drag there selects text.
        draggable={!renaming}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData(PAGE_TYPE, page.id);
          onDrag(true);
        }}
        onDragEnd={() => onDrag(false)}
        onClick={onOpen}
        onDoubleClick={onRename}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target === e.currentTarget) onOpen();
        }}
        className={cn(
          ROW,
          "relative cursor-default focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-(--ad-focus)",
          open ? "bg-(--ad-w-08) text-(--ad-text-1)" : "text-(--ad-text-2) hover:bg-(--ad-w-04)",
          dragged && "opacity-50",
        )}
      >
        {line && (
          <span
            data-line={line}
            className={cn("pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-(--ad-select)", line === "above" ? "-top-px" : "-bottom-px")}
          />
        )}
        <div role="gridcell" className="flex min-w-0 flex-1">
          {renaming ? <PageName name={page.name} onDone={onRenamed} /> : <span className="truncate">{page.name}</span>}
        </div>
        {/* The count, and in its place, with the pointer or the keys, the ⋯. */}
        <div role="gridcell" className="grid min-w-5 shrink-0 place-items-center *:[grid-area:1/1]">
          <span
            className={cn(
              "text-[11px] tabular-nums group-focus-within:opacity-0 group-hover:opacity-0 group-has-[button[data-state=open]]:opacity-0",
              open ? "text-(--ad-text-2)" : "text-(--ad-text-4)",
            )}
          >
            {frames}
          </span>
          <More actions={actions} stop={open} className={cn(MORE, "group-focus-within:opacity-100")} />
        </div>
      </div>
    </RightClickMenu>
  );
};

// A page's name as it's typed. Enter, or leaving it, keeps it; Esc doesn't.
const PageName = ({ name, onDone }: { name: string; onDone: (name?: string) => void }) => (
  <input
    autoFocus
    defaultValue={name}
    maxLength={100}
    aria-label="Page name"
    onFocus={(e) => e.currentTarget.select()}
    onBlur={(e) => onDone(e.currentTarget.value.trim())}
    // The row's own clicks and keys aren't for the field.
    onClick={(e) => e.stopPropagation()}
    onDoubleClick={(e) => e.stopPropagation()}
    onKeyDown={(e) => {
      // An IME's Enter only ends its composition.
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Enter") e.currentTarget.blur();
      if (e.key === "Escape") {
        e.preventDefault();
        onDone();
      }
    }}
    className="-mx-1 w-full min-w-0 rounded-[4px] bg-(--ad-field) px-1 text-(--ad-text-1) ring-1 ring-(--ad-focus) outline-none"
  />
);

/* ── Components ────────────────────────────────────────────────────────── */

// Those that match, best first. Here rather than by cmdk, which would go on
// filtering by the last search once its field is closed.
const matching = (frames: Frame[], search: string) =>
  frames
    .map((frame) => ({ frame, score: search ? defaultFilter(frame.name, search) : 1 }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ frame }) => frame);

const ComponentList = ({ workspaceId, pages, open, frames }: { workspaceId: string; pages: Page[]; open: Page; frames: Frame[] }) => {
  const setFocusComponentName = useWorkspaceStore((s) => s.setFocusComponentName);
  const moveFrames = useMoveFrames(workspaceId);
  // Null: not searching.
  const [search, setSearch] = useState<string | null>(null);
  const searching = search !== null;
  const here = frames.filter((f) => f.page === open.id);
  const shown = matching(here, search?.trim() ?? "");
  const others = pages.filter((p) => p.id !== open.id);

  return (
    <Command shouldFilter={false} label={`On ${open.name}`} className="min-h-0 flex-1 border-t border-(--ad-divider) p-2 outline-none">
      <div className="flex h-7 shrink-0 items-center gap-2 pl-2 text-[12px] font-medium text-(--ad-text-4)">
        {searching ? (
          <>
            <Search className="size-3.5 shrink-0" />
            <CommandInput
              autoFocus
              value={search}
              onValueChange={setSearch}
              // Handled, so the canvas's Escape doesn't also run (keys/dispatcher).
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                e.preventDefault();
                setSearch(null);
              }}
              placeholder={`Search ${open.name}...`}
              className="font-normal"
            />
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate">On {open.name}</span>
        )}
        <button
          onClick={() => setSearch(searching ? null : "")}
          className={ICON_BUTTON}
          aria-label={searching ? "Close search" : "Search components"}
        >
          {searching ? <X className="size-3.5" /> : <Search className="size-3.5" />}
        </button>
      </div>

      <CommandList className="min-h-0 flex-1">
        {here.length === 0 && <div className={NOTE}>Nothing on {open.name} yet</div>}
        {here.length > 0 && shown.length === 0 && <div className={NOTE}>No matching components</div>}
        {shown.map(({ name }) => {
          const actions = others.map((page) => ({
            label: `Move to ${page.name}`,
            run: () => moveFrames.mutate({ page: page.id, names: [name] }),
          }));
          return (
            <RightClickMenu key={name} actions={actions}>
              <CommandItem
                value={name}
                // At once: going down the list, a glide to each one is a wait. The
                // other ways to a component (a View button, a comment) still glide.
                onSelect={() => setFocusComponentName(name, true)}
                className={cn(
                  ROW,
                  "cursor-default text-(--ad-text-2) hover:bg-(--ad-w-04)",
                  // Lit for the search's arrows and Enter.
                  searching ? "data-[selected=true]:bg-(--ad-w-08)" : "data-[selected=true]:not-hover:bg-transparent",
                )}
              >
                <Blocks className="size-3.5 shrink-0 text-(--ad-text-4)" strokeWidth={1.75} />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {actions.length > 0 && <More actions={actions} stop={false} className={MORE} />}
              </CommandItem>
            </RightClickMenu>
          );
        })}
      </CommandList>
    </Command>
  );
};
