import { useEffect, useRef, useState, type ReactNode } from "react";
import { openLink } from "@/shared/open-link";

// Open in Antidraw: this canvas in the Mac app, where it can be forked into a
// workspace of one's own. A button in two halves. The first is a link to
// antidraw://s/<slug> (the shell's shared/open-link.ts), which the app answers
// to. A page can't tell whether anything did: with no app installed the click
// does nothing it can see, so it also opens what the second half holds, where
// to get the app and the page's own link, for whoever nothing opened for.
// Sized as the app's own Publish button is (PublishTitlebarButton), 26px, and
// the menu is set in the type and colours of the panel under that one
// (components/publish in the shell).

const DOWNLOAD_URL = "https://antidraw.com";

// The app is for Macs. An iPad says it's one too, but gets the list, which
// has no button (main.tsx's TOUCH).
const MAC = /mac/i.test(navigator.platform || navigator.userAgent);

const Icon = ({ className = "size-3.5", children }: { className?: string; children: ReactNode }) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    {children}
  </svg>
);

const half =
  "flex cursor-pointer items-center bg-[#e0e0e0] transition-colors hover:bg-white focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60";
const row =
  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white/60";

// `address`: the hint is a web address, set as the app sets a site's.
const RowText = ({
  icon,
  title,
  hint,
  address,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  address?: boolean;
}) => (
  <>
    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-neutral-400">
      {icon}
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-[13px] text-[#e0e0e0]">{title}</span>
      <span className={`mt-px block truncate text-[#9a9a9a] ${address ? "font-mono text-[11px]" : "text-[11.5px]"}`}>
        {hint}
      </span>
    </span>
  </>
);

export const OpenInAntidraw = ({ slug }: { slug: string }) => {
  const [open, setOpen] = useState(false);
  // The link to the app was just clicked: the menu says so, and what to do if
  // nothing came of it.
  const [tried, setTried] = useState(false);
  const [copied, setCopied] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    setTried(false);
    setCopied(false);
  };

  // Put away by Escape, or a click anywhere else.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    const onPointer = (event: PointerEvent) => !root.current?.contains(event.target as Node) && close();
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  const page = `${location.host}/s/${slug}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}/s/${slug}`);
      setCopied(true);
    } catch {
      // The browser wouldn't. The link is there in the row to read.
    }
  };

  return (
    <div ref={root} className="absolute right-4 top-3 z-10 font-sans antialiased">
      {MAC ? (
        <div className="flex h-[26px] gap-px rounded-lg bg-[#bebebe] text-[13px] font-medium text-neutral-900">
          {/* A link, so the browser asks to open the app as it does for any
              other; the click isn't stopped. */}
          <a
            href={openLink(slug)}
            className={`${half} rounded-l-lg px-2.5`}
            onClick={() => {
              setTried(true);
              setOpen(true);
            }}
          >
            Open in Antidraw
          </a>
          <button
            type="button"
            aria-label="More options"
            aria-expanded={open}
            className={`${half} w-6 justify-center rounded-r-lg`}
            onClick={() => (open ? close() : setOpen(true))}
          >
            <Icon className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`}>
              <path d="m6 9 6 6 6-6" />
            </Icon>
          </button>
        </div>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          className={`${half} h-[26px] rounded-lg px-2.5 text-[13px] font-medium text-neutral-900`}
          onClick={() => (open ? close() : setOpen(true))}
        >
          Open in Antidraw
        </button>
      )}
      {/* Always there, so what it comes to say is read out. */}
      <div role="status">
        {open && (
          <div className="absolute right-0 top-[calc(100%+8px)] w-[280px] rounded-[14px] border border-[#3a3a3a] bg-[#2c2c2c] p-2 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.8)]">
            {(tried || !MAC) && (
              <div className="px-2 pt-2 pb-3">
                <p className="text-[15px] font-medium tracking-[-0.01em] text-[#e0e0e0]">
                  {MAC ? "Opening Antidraw…" : "Antidraw is a Mac app"}
                </p>
                <p className="mt-1 text-[12px] leading-[1.5] text-balance text-[#9a9a9a]">
                  {MAC
                    ? "Nothing opened? You'll need the app."
                    : "Open this page on a Mac to work on this canvas in the app."}
                </p>
              </div>
            )}
            <a href={DOWNLOAD_URL} target="_blank" rel="noopener" className={row}>
              <RowText
                icon={
                  <Icon>
                    <path d="M12 15V3" />
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <path d="m7 10 5 5 5-5" />
                  </Icon>
                }
                title={MAC ? "Download Antidraw" : "See Antidraw"}
                hint="Free, for Macs"
              />
              <Icon className="size-[13px] text-neutral-500">
                <path d="M7 7h10v10" />
                <path d="M7 17 17 7" />
              </Icon>
            </a>
            <button type="button" className={row} onClick={copy}>
              <RowText
                icon={
                  copied ? (
                    <Icon>
                      <path d="M20 6 9 17l-5-5" />
                    </Icon>
                  ) : (
                    <Icon>
                      <path d="M9 17H7A5 5 0 0 1 7 7h2" />
                      <path d="M15 7h2a5 5 0 1 1 0 10h-2" />
                      <path d="M8 12h8" />
                    </Icon>
                  )
                }
                title={copied ? "Link copied" : "Copy link"}
                hint={page}
                address
              />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
