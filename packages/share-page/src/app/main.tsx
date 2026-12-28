import { Component, StrictMode, Suspense, lazy, useEffect, useMemo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { sitePages, type CanvasFile, type CanvasFileV1 } from "@/renderer/canvas/canvas-file";
import { READY_ATTRIBUTE, isShot } from "../shot";
import { siteFor, slugFromPath } from "../site";
import { Message } from "./Message";
import { TouchSnapshot } from "./touch/TouchSnapshot";
import "./app.css";

// The share page, over the site published at <slug>.antidraw.app.
// canvas.json says which components to show, on which page and where. With a mouse or
// trackpad it is the shell's canvas, read-only (./CanvasView). On a phone or
// tablet it is the components as a list, one running at a time (./touch):
// the canvas runs them all at once, which is more memory than a page gets
// there.

const SITE_URL_PATTERN =
  import.meta.env.VITE_SITE_URL_PATTERN ??
  // The site Worker's `npm run dev` (@antidraw/site-worker).
  (import.meta.env.DEV ? "http://*.localhost:8787" : "https://*.antidraw.app");

// A phone or tablet: its main pointer is a finger. A laptop with a touch
// screen has a trackpad for that, and keeps the canvas. Read once: a page
// doesn't change devices.
const TOUCH = window.matchMedia("(pointer: coarse)").matches;

// The page as its preview image is taken of it (../shot.ts): always the
// canvas, with nothing of the page's own over it. Said on <html> for app.css.
const SHOT = isShot(location.search);
if (SHOT) document.documentElement.dataset.shot = "";

const CanvasView = lazy(() => import("./CanvasView"));

// What this version of the site will show whatever the page does: no canvas,
// or one with nothing on it. Photographed, it's the picture as it is, at
// once, rather than a wait for frames that aren't coming, and the same wait
// again on each try. A canvas that couldn't be loaded isn't one of these:
// it may load on the next try.
const Final = ({ text }: { text: string }) => {
  useEffect(() => {
    if (!SHOT) return;
    document.documentElement.setAttribute(READY_ATTRIBUTE, "");
    return () => document.documentElement.removeAttribute(READY_ATTRIBUTE);
  }, []);
  return <Message text={text} />;
};

// The canvas arrives in a second request, which can fail when the first
// didn't. Without this the page would go blank.
class CanvasBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <Message text="This canvas could not be loaded" /> : this.props.children;
  }
}

class NotPublished extends Error {}

const snapshotOf = (file: CanvasFile | CanvasFileV1) => ({ name: file.name, pages: sitePages(file) });

const SharedCanvas = ({ slug }: { slug: string }) => {
  const site = useMemo(() => siteFor(SITE_URL_PATTERN, slug), [slug]);
  const { data, error, isPending } = useQuery({
    queryKey: ["canvas-file", site.canvasFile],
    queryFn: async (): Promise<CanvasFile | CanvasFileV1> => {
      const res = await fetch(site.canvasFile);
      if (res.status === 404) throw new NotPublished();
      if (!res.ok) throw new Error(`canvas.json: ${res.status}`);
      return res.json();
    },
    select: snapshotOf,
    retry: (failures, error) => !(error instanceof NotPublished) && failures < 3,
  });

  if (isPending) return <Message text="Loading…" />;
  if (error instanceof NotPublished) return <Final text="There's no canvas here" />;
  // Only when there is nothing to show: canvas.json is read again when the
  // page comes back into view, and a snapshot that has loaded stays up if
  // that fails.
  if (!data) return <Message text="This canvas could not be loaded" />;
  if (data.pages.every((page) => page.components.length === 0)) return <Final text="Nothing here yet" />;

  if (TOUCH && !SHOT) return <TouchSnapshot name={data.name} pages={data.pages} frameUrl={site.frameUrl} />;
  return (
    <CanvasBoundary>
      <Suspense fallback={<Message text="Loading…" />}>
        <CanvasView name={data.name} pages={data.pages} frameUrl={site.frameUrl} shot={SHOT} />
      </Suspense>
    </CanvasBoundary>
  );
};

const slug = slugFromPath(location.pathname);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={new QueryClient()}>
      {slug ? <SharedCanvas slug={slug} /> : <Final text="There's no canvas here" />}
    </QueryClientProvider>
  </StrictMode>,
);
