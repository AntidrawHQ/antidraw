// Serves published sites: <slug>.<SITE_DOMAIN>/<path>. The slug names a site
// in D1, whose row also says which publish is live; its permanent id keys its
// files and manifests in R2, and SiteServer does the rest
// (@antidraw/site-upload). @antidraw/server writes both; this Worker only reads.
//
// A site is a workspace's built components (preview.html and its assets) and
// its canvas.json, not a page to visit: the canvas that shows them is the
// share page (SHARE_URL_PATTERN, on antidraw.com), which loads canvas.json
// from here and each component in an iframe of /preview. So / sends visitors
// to the share page, and canvas.json may be read from any origin.
// /_antidraw/og.jpg is a picture of that canvas, the site's preview image
// (see PREVIEW_PATH).
//
// Each site gets its own subdomain, so its own origin: one site's code cannot
// read another's storage, and none of it runs on the product's domain
// (antidraw.com). Cookies are the exception: until antidraw.app is on the
// Public Suffix List, sibling subdomains are same-site, and a site can set a
// cookie on .antidraw.app that every other site receives. Sites are static
// and read no cookies, so nothing served here acts on one.
import { SiteServer, SiteStore, type Current, type FileCache } from "@antidraw/site-upload/server";

export interface Env {
  DB: D1Database;
  SITES: R2Bucket;
  // The server's Flagship app, for `sites-serving` (see fetch below).
  FLAGS: Flagship;
  SITE_DOMAIN: string;
  // A site's share page, with * for its slug: https://antidraw.com/s/*
  SHARE_URL_PATTERN: string;
}

// A slug is one DNS label. Checked only to skip the D1 read for hosts that
// can't name a site (a.b.antidraw.app); the lookup would miss them anyway.
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// Slug -> site id, per isolate. A slug is never repointed while its site
// exists, so the minute only bounds how long a deleted site stays reachable. A
// miss is kept briefly, so a slug published moments ago appears quickly.
const HIT_TTL_MS = 60_000;
const MISS_TTL_MS = 5_000;
const MAX_SLUGS = 1_000;
const slugs = new Map<string, { id: string | null; until: number }>();

async function siteIdFor(db: D1Database, slug: string, now: number): Promise<string | null> {
  const cached = slugs.get(slug);
  if (cached && cached.until > now) return cached.id;
  const row = await db.prepare("SELECT id FROM site WHERE slug = ?").bind(slug).first<{ id: string }>();
  const id = row?.id ?? null;
  slugs.delete(slug);
  if (slugs.size >= MAX_SLUGS) slugs.delete(slugs.keys().next().value!);
  slugs.set(slug, { id, until: now + (id ? HIT_TTL_MS : MISS_TTL_MS) });
  return id;
}

// canvas.json may be read from any origin (see fetch below), and that includes
// its 404: the share page tells a slug with nothing published from a failure.
const cors = (pathname: string, headers: Headers) => {
  if (pathname === "/canvas.json") headers.set("access-control-allow-origin", "*");
};

const plain = (pathname: string, status: number, body: string, headers: Record<string, string> = {}) => {
  const response = new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...headers },
  });
  cors(pathname, response.headers);
  return response;
};

const notFound = (pathname: string) => plain(pathname, 404, "Site not found");

// Which publishes are live: SiteServer asks at most every 5 s per site.
const currentOf = async (db: D1Database, siteId: string): Promise<Current> => {
  const row = await db
    .prepare("SELECT live_publish_id AS live, previous_publish_id AS previous FROM site WHERE id = ?")
    .bind(siteId)
    .first<Current>();
  return row ?? { live: null, previous: null };
};

// What every site answers while sites-serving is off: a page of its own, with
// nothing to load, since it may be all a visitor sees for a while.
const UNAVAILABLE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Temporarily unavailable · Antidraw</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#1e1e1e;color:#e0e0e0;font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<main style="max-width:360px;padding:24px;text-align:center">
<p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#9a9a9a">Antidraw</p>
<h1 style="margin:0;font-size:18px;font-weight:500">Antidraw sites are temporarily unavailable.</h1>
<p style="margin:8px 0 0;color:#9a9a9a">Try again later.</p>
</main>
</body>
</html>
`;

const unavailable = (pathname: string) => {
  const response = new Response(UNAVAILABLE_PAGE, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "3600" },
  });
  // So the share page can tell canvas.json's 503 from a network failure.
  cors(pathname, response.headers);
  return response;
};

// `sites-serving` is the emergency switch: off takes every site down, and a
// rule on `slug` takes one down. Unlike a feature that hasn't launched, it
// fails open: Flagship being unreachable mustn't take every site with it.
const isServing = async (flags: Flagship, slug: string) => {
  try {
    return await flags.getBooleanValue("sites-serving", true, { slug });
  } catch (error) {
    console.error("Couldn't evaluate the sites-serving flag:", error);
    return true;
  }
};

// One store and one server per isolate, so their caches last across requests.
let store: SiteStore | undefined;
let server: SiteServer | undefined;

// The site's preview image: a picture of its canvas, for links to its share
// page (og:image) and the app's dashboard. @antidraw/server takes one of each
// publish soon after it goes live (its services/preview.service.ts), so the
// live version's may not be there yet: until it is, the last version's is
// served. The path is the Worker's own, like /, under a folder a site's
// build doesn't have: a site's own /og.jpg, a likely name for a picture of
// its own, is still the site's.
const PREVIEW_PATH = "/_antidraw/og.jpg";

const preview = async (request: Request, env: Env, siteId: string, pathname: string) => {
  try {
    const { live, previous } = await currentOf(env.DB, siteId);
    store ??= new SiteStore({ bucket: env.SITES });
    for (const publishId of [live, previous]) {
      if (!publishId) continue;
      const image = await store.getPreview(siteId, publishId);
      if (!image) continue;
      const headers = {
        "content-type": "image/jpeg",
        // A version's picture doesn't change, but which version is live
        // does, so it's kept for minutes, not for good. The last version's,
        // standing in, is asked about every time: the new one is on its way.
        "cache-control": publishId === live ? "public, max-age=300" : "public, max-age=0, must-revalidate",
        etag: `"${publishId}"`,
      };
      if (request.headers.get("if-none-match") === headers.etag) return new Response(null, { status: 304, headers });
      return new Response(request.method === "HEAD" ? null : image.body, { headers });
    }
    return plain(pathname, 404, "No preview yet");
  } catch (error) {
    console.error(error);
    return plain(pathname, 503, "Temporarily unavailable", { "retry-after": "1" });
  }
};

const serve = async (request: Request, env: Env, ctx: ExecutionContext, slug: string, pathname: string) => {
  if (!SLUG_RE.test(slug)) return notFound(pathname);
  let siteId: string | null;
  try {
    siteId = await siteIdFor(env.DB, slug, Date.now());
  } catch (error) {
    // D1 failed: answer as SiteServer does when R2 fails, a 503 the share
    // page can see and retry, not the runtime's error page.
    console.error(error);
    return plain(pathname, 503, "Temporarily unavailable", { "retry-after": "1" });
  }
  if (!siteId) return notFound(pathname);

  if (pathname === "/") {
    // 302: where the share page lives may change.
    return new Response(null, {
      status: 302,
      headers: { location: env.SHARE_URL_PATTERN.replace("*", slug), "cache-control": "no-store" },
    });
  }

  if (pathname === PREVIEW_PATH && (request.method === "GET" || request.method === "HEAD")) {
    return preview(request, env, siteId, pathname);
  }

  store ??= new SiteStore({ bucket: env.SITES });
  server ??= new SiteServer({
    store,
    current: (id) => currentOf(env.DB, id),
    cache: (caches as unknown as { default: FileCache }).default,
  });
  const response = await server.fetch(request, siteId, ctx);
  // Public, and fetched without credentials, so any origin will do: the
  // share page, and the web canvas's dev server and preview deployments.
  cors(pathname, response.headers);
  return response;
};

export default {
  async fetch(request, env, ctx) {
    const { hostname: host, pathname } = new URL(request.url);
    const suffix = `.${env.SITE_DOMAIN}`;
    const slug = host.endsWith(suffix) ? host.slice(0, -suffix.length) : "";
    // Asked first, so a site that's down answers the same whether or not it
    // exists, and D1 isn't read while sites are off.
    const response = (await isServing(env.FLAGS, slug))
      ? await serve(request, env, ctx, slug, pathname)
      : unavailable(pathname);
    // Sites are whatever their owners published, nothing we vouch for, so
    // none of them is offered to search engines. A header, not a robots.txt
    // Disallow, which would stop crawlers from ever seeing it.
    response.headers.set("x-robots-tag", "noindex");
    return response;
  },
} satisfies ExportedHandler<Env>;
