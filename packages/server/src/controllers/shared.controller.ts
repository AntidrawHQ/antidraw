import { Hono } from "hono";
import { getDb } from "../db";
import { requireBearer, type AuthedEnv } from "../lib/require-session";
import { respond, respondError } from "../lib/respond";
import { findPublishedSite } from "../services/site.service";
import { forkAccess } from "../services/source.service";

// A published site by its slug, for people it isn't theirs: what the share
// page's Open in Antidraw hands the app (antidraw://s/<slug>).
//
//   GET  /api/shared/:slug       -> { site }  (as GET /api/sites lists the owner's own)
//   POST /api/shared/:slug/fork  -> { id, remote, token, expiresAt, commit, depth, title, version, filesUrl }
//
// The first is for anyone, as the share page is: it says nothing the page
// and the site's canvas.json don't, but the site's id, which opens nothing by
// itself. The second is for anyone signed in: a link to a site is a link to
// its source. It answers as the owner's POST /api/sites/:id/fork does, with
// the id of the site the slug named, and its token can only read.
//
// Neither is behind the `publish` flag, which is about publishing: a site
// that's live can be opened by people who can't publish yet.
export const sharedController = new Hono<AuthedEnv>();

const patterns = (env: AuthedEnv["Bindings"]) => ({ share: env.SHARE_URL_PATTERN, files: env.SITE_URL_PATTERN });

sharedController.get("/:slug", async (ctx) => {
  const site = await findPublishedSite(getDb(ctx.env), ctx.req.param("slug"), patterns(ctx.env));
  if (!site) return respondError(ctx, 404, "SITE_NOT_FOUND", "No such site");
  // Its version changes with the next publish.
  ctx.header("cache-control", "no-store");
  return ctx.json({ site });
});

sharedController.post("/:slug/fork", requireBearer, async (ctx) => {
  const db = getDb(ctx.env);
  const site = await findPublishedSite(db, ctx.req.param("slug"), patterns(ctx.env));
  if (!site) return respondError(ctx, 404, "SITE_NOT_FOUND", "No such site");
  const access = await forkAccess(db, ctx.env.ARTIFACTS, site.id, ctx.env.SITE_URL_PATTERN);
  return respond(
    ctx,
    access.map((source) => ({ id: site.id, ...source })),
  );
});
