import { useEffect, useMemo, useState } from "react";
import type { PublishedSite } from "@/main/api";
import { ForkButton } from "@/renderer/published/Fork";
import { cn } from "@/renderer/lib/utils";
import { CARD, CARDS, CARD_META, CARD_THUMB, HEADINGS, META, NAME, THUMB, ago, cardKeys, rowKeys, useFirstRows } from "./LocalList";

// What the account has published, as rows, the latest published first. A
// click, or Enter, opens one view-only in the window's other tab; its Fork
// makes a workspace of it (published/Fork.tsx). One stop for Tab, and ↑ ↓ Home
// End through it, as the Local list; Tab from a row goes to its Fork. As cards
// too, as that list is.

type Props = {
  items: PublishedSite[];
  onOpen: (site: PublishedSite) => void;
  onFork: (site: PublishedSite) => void;
};

const COLS = "grid-cols-[minmax(0,2.4fr)_minmax(0,2fr)_88px]";

// The site's preview image: a picture of its canvas, taken by the server
// soon after the version went live and served with the site's files
// (_antidraw/og.jpg). On the canvas's grey: a site that has no picture yet,
// or whose picture can't be loaded, is that grey alone. The version in the
// address is for the cache: a new version's picture has a new address.
//
// The picture takes a minute or so to be taken, longer if the server has to
// try again. Until then its address answers 404 (a first version) or with the
// last version's picture (a republish). So while a version is new, the tile
// asks at a new address every 15 s (`try`, the 15 s since it went live), each
// one not yet cached. The plain address is asked for only after that, so it
// holds the new picture unless the server took longer than that to take it.
const FRESH_MS = 3 * 60_000;
const RETRY_MS = 15_000;

const SiteThumb = ({ site, className }: { site: PublishedSite; className: string }) => {
  // When this version's asking began: when it went live, or now, if the
  // server's clock is ahead of this one's, so it can't go on for longer.
  const start = useMemo(() => Math.min(site.publishedAt, Date.now()), [site.publishedAt]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    // Now, before anything: a version listed after its asking is over is
    // still to be shown at its plain address, not at the try for an old now.
    setNow(Date.now());
    if (Date.now() - start >= FRESH_MS) return;
    const every = setInterval(() => {
      setNow(Date.now());
      if (Date.now() - start >= FRESH_MS) clearInterval(every);
    }, RETRY_MS);
    return () => clearInterval(every);
  }, [start]);
  const age = Math.max(0, now - start);
  const attempt = age < FRESH_MS ? Math.floor(age / RETRY_MS) + 1 : 0;
  const src = `${site.filesUrl}/_antidraw/og.jpg?v=${site.version}${attempt ? `&try=${attempt}` : ""}`;

  // A try that fails leaves the last picture that loaded, if there is one.
  const [loaded, setLoaded] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const showing = failed === src ? loaded : src;
  return (
    <div className={cn(className, "relative overflow-hidden bg-(--ad-canvas)")}>
      {showing && (
        <img
          src={showing}
          alt=""
          draggable={false}
          loading="lazy"
          onLoad={() => setLoaded(showing)}
          onError={() => showing === src && setFailed(src)}
          // Filled, its edges cut: the picture is wider than the tile.
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </div>
  );
};

export const PublishedRows = ({ items, onOpen, onFork }: Props) => {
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
            // Its own Enter, not its Fork's.
            onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen(site)}
            className={cn(
              "group -mx-2 grid scroll-mt-9 scroll-mb-2 cursor-default items-center gap-4 rounded-[10px] px-2 py-1.5 outline-none hover:bg-(--ad-tab-hover) focus-visible:bg-(--ad-tab-hover)",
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
            <span role="gridcell" className="flex justify-end">
              <ForkButton site={site} onFork={onFork} tabIndex={stop === site.id ? 0 : -1} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const PublishedCards = ({ items, onOpen, onFork }: Props) => {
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
          onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen(site)}
          className={cn(CARD, "hover:bg-(--ad-tab-hover)")}
        >
          <div role="gridcell">
            <SiteThumb site={site} className={CARD_THUMB} />
            <div className="mt-2.5 flex items-start gap-2 pb-0.5 pl-0.5">
              <div className="min-w-0 flex-1">
                <div className={NAME}>{site.title}</div>
                <div className={CARD_META}>
                  v{site.version} · {ago(site.publishedAt)}
                </div>
              </div>
              <ForkButton site={site} onFork={onFork} tabIndex={stop === site.id ? 0 : -1} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
