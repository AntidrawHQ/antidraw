import { net } from "electron";
import { getWorkspacePath, getWorkspaceSourcePath } from "@/main/api/init";
import { frameLayouts } from "@/main/api/models/frame-layout.model";
import { framePages, pages as pageTable } from "@/main/api/models/page.model";
import { workspaces, type Workspace } from "@/main/api/models/workspace.model";
import { db } from "@/main/db";
import { npmInstall } from "@/main/lib/package-manager";
import { cloudFetch } from "@/main/services/account.service";
import { forkSite, type ForkEvent } from "@/main/services/fork";
import type { SitePage } from "@/renderer/canvas/canvas-file";

// A fork of one of the account's published sites, as a new workspace on this
// Mac (fork.ts), with the app's server, disk and database.

export type ForkWorkspaceEvent = ForkEvent<Workspace>;

/** The signal cancels it (fork.ts's `signal`). */
export async function* forkPublishedSite(siteId: string, signal?: AbortSignal): AsyncGenerator<ForkWorkspaceEvent> {
  const id = crypto.randomUUID();
  // forkSite makes the workspace's folder, and the folder of workspaces with
  // it, where a failure is one it says.
  yield* forkSite<Workspace>({
    siteId,
    signal,
    workspaceDir: getWorkspacePath(id),
    sourceDir: getWorkspaceSourcePath(id),
    // cloudFetch as fetch, as a publish has it: signed out is the server's
    // 401, unreachable is a network error.
    request: async (pathname, init) => {
      const response = await cloudFetch(pathname, init);
      if (response.isOk()) return response.value;
      if (response.error.code === "SIGNED_OUT") return new Response(null, { status: 401 });
      throw new TypeError(response.error.message);
    },
    // Over net.fetch, as the app's other requests go (the system's proxy and
    // certificates). No cookies, and the repo's token stays with its host.
    fetch: (url, init) => net.fetch(String(url), { ...init, credentials: "omit", redirect: "error" }),
    npmInstall,
    save: ({ name, siteId, version, pages }) =>
      saveFork({ id, name, forkedFromSiteId: siteId, forkedFromVersion: version }, pages),
  });
}

// The workspace with its pages and where its frames are: all of it or none.
// Without pages it gets its first as any workspace does, and the canvas lays
// the frames out itself.
const saveFork = async (values: typeof workspaces.$inferInsert & { id: string }, sitePages: SitePage[]) => {
  const now = Date.now();
  const pages = sitePages.map(({ name, components, layouts }, position) => ({
    // Its own: the site's are still the pages of the workspace it's from.
    id: crypto.randomUUID(),
    name,
    position,
    // The first is the oldest (readPages).
    createdAt: new Date(now + position),
    components,
    layouts,
  }));
  const onPages = pages.flatMap(({ id: pageId, components }) =>
    components.map(({ name: componentName }) => ({ workspaceId: values.id, componentName, pageId })),
  );
  const places = pages.flatMap(({ layouts }) => layouts.map((layout) => ({ ...layout, workspaceId: values.id })));
  const [[workspace]] = await db.batch([
    db.insert(workspaces).values(values).returning(),
    ...(pages.length > 0
      ? [
          db
            .insert(pageTable)
            .values(pages.map(({ id, name, position, createdAt }) => ({ id, workspaceId: values.id, name, position, createdAt }))),
        ]
      : []),
    // A frame the file has twice is where it's first.
    ...(onPages.length > 0 ? [db.insert(framePages).values(onPages).onConflictDoNothing()] : []),
    ...(places.length > 0 ? [db.insert(frameLayouts).values(places).onConflictDoNothing()] : []),
  ]);
  return workspace!;
};
