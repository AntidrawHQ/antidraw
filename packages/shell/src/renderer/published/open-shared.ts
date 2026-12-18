import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { getSharedSite } from "@/renderer/lib/api";
import { forkUnderWay } from "@/renderer/lib/use-create-workspace-flow";
import { useOpenPublished } from "@/renderer/lib/workspace-ops";

// A share page's Open in Antidraw (shared/open-link.ts): main hands the main
// window the slug its link named, and the site published there opens in the
// tab, view-only, as one of the account's own does from the dashboard. It's
// the canvas the page showed, and as far from this Mac: its frames are the
// site's own pages, and nothing of it is here until its Fork is clicked
// (./PublishedViewer.tsx).

// Not under a fork: the tab is the fork's to take when it's done.
const forking = () => {
  if (!forkUnderWay()) return false;
  toast("Open the link again once the fork is done");
  return true;
};

export const useOpenShared = () => {
  const openPublished = useOpenPublished();
  const latest = useRef(openPublished);
  latest.current = openPublished;
  // Counts the links: one that came while another was being looked up is the
  // one that opens.
  const links = useRef(0);

  useEffect(
    () =>
      window.electronAPI?.onOpenShared?.(async (slug) => {
        const link = ++links.current;
        if (forking()) return;
        const site = await getSharedSite(slug);
        if (link !== links.current) return;
        if (site.isErr()) return void toast(site.error.message);
        if (forking()) return;
        await latest.current(site.value);
      }),
    [],
  );
};
