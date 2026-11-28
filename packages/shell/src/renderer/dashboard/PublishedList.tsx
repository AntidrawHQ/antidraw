import { useEffect, useState } from "react";
import type { PublishedSite } from "@/main/api";
import { cn } from "@/renderer/lib/utils";
import { CARD, CARDS, CARD_META, CARD_THUMB, HEADINGS, META, NAME, THUMB, ago, cardKeys, rowKeys, useFirstRows } from "./LocalList";

// What the account has published, as rows, the latest published first. A
// click, or Enter, opens one view-only in the window's other tab. One stop for
// Tab, and ↑ ↓ Home End through it, as the Local list. As cards too, as that
// list is.

const COLS = "grid-cols-[minmax(0,2.4fr)_minmax(0,2fr)_88px]";

// The site's preview image: a picture of its canvas, taken by the server
// soon after the version went live and served with the site's files
// (_antidraw/og.jpg). On the canvas's grey: a site that has no picture yet,
// or whose picture can't be loaded, is that grey alone. The version in the
// address is for the cache: a new version's picture has a new address.
//
// The picture takes a minute or so to be taken. Until then its address
// answers 404 (a first version) or with the last version's picture (a
// republish). So while a version is new, the tile asks again every 15 s; a
// new `try` is a new address, so it isn't the one already cached.
const FRESH_MS = 2 * 60_000;
const RETRY_MS = 15_000;

const SiteThumb = ({ site, className }: { site: PublishedSite; className: string }) => {
  const [tries, setTries] = useState(0);
  useEffect(() => {
    // Capped, so a clock that's off from the server's can't keep it asking.
    const end = Math.min(site.publishedAt, Date.now()) + FRESH_MS;
    if (Date.now() >= end) return;
    const every = setInterval(() => (Date.now() < end ? setTries((n) => n + 1) : clearInterval(every)), RETRY_MS);
    return () => clearInterval(every);
  }, [site.publishedAt]);
  const src = `${site.filesUrl}/_antidraw/og.jpg?v=${site.version}${tries ? `&try=${tries}` : ""}`;
  const [failed, setFailed] = useState<string>();
  return (
    <div className={cn(className, "relative overflow-hidden bg-[#282828]")}>
      {failed !== src && (
        <img
          src={src}
          alt=""
          draggable={false}
          loading="lazy"
          onError={() => setFailed(src)}
          // Filled, its edges cut: the picture is wider than the tile.
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </div>
  );
};

export const PublishedRows = ({
  items,
  onOpen,
}: {
  items: PublishedSite[];
  onOpen: (site: PublishedSite) => void;
}) => {
  const shown = useFirstRows(items);
  // Tab stops at the row the keys were last on, or at the first.
  const [last, setLast] = useState<string>();
  const stop = items.some((site) => site.id === last) ? last : items[0]?.id;
  return (
    <div role="grid" aria-label="Published" aria-rowcount={items.length + 1} onKeyDown={rowKeys}>
      {/* Stays on top of the rows as they scroll under it, as the Local list's. */}
      <div role="row" className={cn(HEADINGS, COLS)}>
        <span role="columnheader">Name</span>
        <span role="columnheader">Published</span>
        <span role="columnheader" aria-label="Actions" />
      </div>
      <div role="rowgroup" className="space-y-1">
        {shown.map((site) => (
          <div
            key={site.id}
            role="row"
            tabIndex={stop === site.id ? 0 : -1}
            onFocus={() => setLast(site.id)}
            onClick={() => onOpen(site)}
            onKeyDown={(e) => e.key === "Enter" && onOpen(site)}
            className={cn(
              "group -mx-2 grid scroll-mt-9 scroll-mb-2 cursor-default items-center gap-4 rounded-[10px] px-2 py-1.5 outline-none hover:bg-[#313131] focus-visible:bg-[#313131]",
              COLS,
            )}
          >
            <div role="gridcell" className="flex min-w-0 items-center gap-4">
              <SiteThumb site={site} className={THUMB} />
              <span className={NAME}>{site.title}</span>
            </div>
            <span role="gridcell" className={META}>
              v{site.version} · {ago(site.publishedAt)}
            </span>
            {/* Fork's place. */}
            <span role="gridcell" />
          </div>
        ))}
      </div>
    </div>
  );
};

export const PublishedCards = ({
  items,
  onOpen,
}: {
  items: PublishedSite[];
  onOpen: (site: PublishedSite) => void;
}) => {
  const shown = useFirstRows(items);
  // Tab stops at the card the keys were last on, or at the first.
  const [last, setLast] = useState<string>();
  const stop = items.some((site) => site.id === last) ? last : items[0]?.id;
  return (
    <div role="grid" aria-label="Published" onKeyDown={cardKeys} className={CARDS}>
      {shown.map((site) => (
        <div
          key={site.id}
          role="row"
          tabIndex={stop === site.id ? 0 : -1}
          onFocus={() => setLast(site.id)}
          onClick={() => onOpen(site)}
          onKeyDown={(e) => e.key === "Enter" && onOpen(site)}
          className={cn(CARD, "hover:bg-[#313131]")}
        >
          <div role="gridcell">
            <SiteThumb site={site} className={CARD_THUMB} />
            <div className="mt-2.5 pb-0.5 pl-0.5">
              <div className={NAME}>{site.title}</div>
              <div className={CARD_META}>
                v{site.version} · {ago(site.publishedAt)}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
