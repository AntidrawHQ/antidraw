# @antidraw/server

The antidraw **cloud API** — a [Hono](https://hono.dev) app running on a
[Cloudflare Worker](https://developers.cloudflare.com/workers/), backed by
[D1](https://developers.cloudflare.com/d1/) (SQLite) via Drizzle.

This is the real, network-exposed backend. It is **not** the in-Electron API in
`@antidraw/shell` (that one runs inside the Electron main process over the
private `antidraw://app/api/*` scheme and is not network-exposed). The trust
boundary for cloud operations — "can this user publish/sync" — lives here,
where Cloudflare credentials are held and never reach any client.

## Conventions

Mirrors `@antidraw/shell`: thin Hono controllers → services returning
[`neverthrow`](https://github.com/supermacro/neverthrow) `Result`s with a
`{ status, code, message }` error (`src/lib/errors.ts`). `respond()`
(`src/lib/respond.ts`) serializes a `Result` to a JSON response. Validate input
with `@hono/zod-validator` + `zod`. Imports are **relative** (wrangler's esbuild
does not resolve tsconfig path aliases).

Every app and controller is typed `new Hono<AppEnv>()` (`src/lib/env.ts`).
Hono does not check that a mounted sub-app's env matches its parent, so a bare
`new Hono()` compiles and then leaves `ctx.env` typed as `unknown`.

Failures answer with one shape on every path — including a route miss and an
uncaught throw, which `app.notFound` / `app.onError` route through the same
envelope:

```json
{ "error": { "code": "NOT_FOUND", "message": "Not found" } }
```

```
src/
  index.ts               # createApp(): mounts controllers under /api + fallbacks
  controllers/           # thin Hono sub-apps (one per feature)
  services/              # business logic, returns Result<_, ApiError>
  models/                # drizzle tables, one file per feature
    auth.model.ts        # better-auth's tables — generated, never hand-edit
  db/
    index.ts             # getDb(env) -> request-scoped drizzle client
    schema.ts            # re-exports every models/*.model.ts
    migrations/          # generated SQL, applied via wrangler
  lib/                   # env (bindings), errors, respond helper, auth wiring, feature flags
```

Worker binding types are hand-maintained in `src/lib/env.ts` — with six
bindings (D1, R2, Artifacts, Flagship, a queue, Browser Run) and a few vars
and secrets, that is the single source of truth, so there is no
`wrangler types` step to keep in sync.

## Develop

```sh
cd packages/server
npm run dev          # wrangler dev --env dev — local Worker + D1 on http://localhost:8799
npm test             # vitest
npm run typecheck
```

Tests that need storage run the real Worker in workerd with local D1 and R2
(`src/test/harness.ts`, Wrangler's test harness); the rest call the Hono app
directly. Artifacts has no local mode, so tests run
`src/test/wrangler.jsonc`, which binds `ARTIFACTS` to a stub Worker
(`src/test/artifacts-stub`), and `npm run dev` uses a real namespace of its
own, `sites-dev` (wrangler.jsonc's `dev` environment; a `wrangler login` is
needed), so a local server never reaches production's repos. `FLAGS` is bound
to another stub (`src/test/flags-stub`), so a test sets each flag
(`TestServer.flags`); the harness starts with `publish` on. `BROWSER` is bound
to a third (`src/test/browser-stub`), so no test runs a browser: its
screenshot is a few bytes that name the page asked for
(`TestServer.browser`). The preview queue is real, in workerd.

`GET /api/health` → `{ "status": "ok", "service": "antidraw-server" }`.

For local secrets, copy `.dev.vars.example` to `.dev.vars` (gitignored).

### Schema changes

```sh
npm run db:generate           # drizzle-kit -> src/db/migrations/*.sql
npm run db:migrate:local      # apply to local D1 (for `wrangler dev`)
```

Add or edit a `src/models/*.model.ts` (re-exported from `src/db/schema.ts`),
generate, then apply. Migrations are applied by `wrangler d1 migrations apply`,
not by drizzle-kit.

better-auth owns `src/models/auth.model.ts`. After changing the auth config's
plugins, regenerate it, then generate a migration as above:

```sh
npm run auth:generate         # better-auth CLI -> src/models/auth.model.ts
```

## Auth

[better-auth](https://better-auth.com) (`src/lib/auth.ts`) serves everything
under `/api/auth/*`: Google sign-in over the Drizzle/D1 adapter, sessions, and
the desktop sign-in flow. Clients authenticate with
`Authorization: Bearer <token>` (better-auth's `bearer` plugin), where the
token is the signed one `/api/auth/desktop/token` returns; raw session tokens
are rejected. The Worker refuses to start if `BETTER_AUTH_SECRET` (32+ chars),
`BETTER_AUTH_URL` or the Google credentials are missing.

- **Gate:** `requireSession` (`src/lib/require-session.ts`) is the only way a
  route reads the signed-in user: `ctx.get("user")` / `ctx.get("session")`, or
  401 in the standard envelope. `GET /api/me` is the simplest example.
- **Identity:** `user.id` is ours; Google's subject lives in
  `account.account_id`. App tables reference `user.id`, so the identity
  provider stays swappable.

### Desktop sign-in

The Electron app signs in through the system browser with a loopback redirect
and PKCE ([RFC 8252](https://datatracker.ietf.org/doc/html/rfc8252) +
[RFC 7636](https://datatracker.ietf.org/doc/html/rfc7636), S256 only). The app
never talks to Google and never holds a Google secret. The endpoints come from
a small better-auth plugin (`src/lib/desktop-auth.plugin.ts`); the protocol
lives in `src/services/auth.service.ts`.

1. The app makes a PKCE verifier + `state`, listens on
   `http://127.0.0.1:<port>/callback`, and opens
   `GET /api/auth/desktop/start?redirect_uri&code_challenge&code_challenge_method=S256&state`
   in the browser. The Worker records the flow and redirects to Google.
2. After Google, better-auth lands on `/api/auth/desktop/callback`. The Worker
   swaps the browser's session for a single-use code (the browser is left
   signed out, whatever the outcome; a session older than the flow doesn't
   count) and redirects to the loopback URL with `?code&state` — or
   `?error&state` if sign-in failed.
3. The app checks `state` and calls `POST /api/auth/desktop/token` with
   `{ code, code_verifier }`, getting `{ token, expiresAt, user }` — a session
   of its own, independent of any browser.

Flow state lives in better-auth's `verification` table and is consumed
atomically, so each hop is single-use. To try it end to end, run `npm run dev`
here (with real Google creds in `.dev.vars`) and the shell alongside it, then
click Publish in the app while signed out.

The client side lives in `@antidraw/shell`: `src/main/services/account.service.ts`
runs the loopback server and PKCE pair in the main process, keeps the token
with `safeStorage` (OS keychain), and makes Worker calls from main with
`Authorization: Bearer`. The renderer never sees the token. The shell points at
`http://localhost:8799` unless `ANTIDRAW_SERVER_URL` is set.

### Google OAuth client

In Google Cloud console → APIs & Services → Credentials, create an OAuth client
of type **Web application** with these authorized redirect URIs:

- `http://localhost:8799/api/auth/callback/google` (local)
- `https://api.antidraw.com/api/auth/callback/google` (production)

Put its ID and secret in `.dev.vars` locally (see `.dev.vars.example`). While
the consent screen is in "Testing", only its listed test users can sign in.

## Publishing

Signed-in users publish a workspace's built components and its `canvas.json`,
served at `<slug>.antidraw.app` by a separate Worker (`@antidraw/site-worker`).
People visit the site's share page, `antidraw.com/s/<slug>` (the `url`
`POST /api/sites` returns): the canvas, which reads `canvas.json` from the site
and shows each component in an iframe of its `/preview`. The site's own `/`
redirects there. `GET /api/sites` lists the user's sites that have a version
live, with each one's share page, where its files are (`filesUrl`, from
`SITE_URL_PATTERN`), its version and when that went live: the app's dashboard
shows them. The routes are in `src/controllers/site.controller.ts`, and
the upload protocol, storage and serving are `@antidraw/site-upload`'s. R2
holds what never changes, keyed by the site's permanent id, never its slug:
files by hash, and each publish's manifest. D1 (`src/models/site.model.ts`)
holds what does: each site's owner, slug, and which publish is live, plus a
row per publish. The routes take only a bearer token, never a cookie.

A commit is one D1 update: the site's live publish switches to this one only
if the site's `seq` is still the one the publish started from. So publishes may
overlap; the first to commit goes live, and the others get `SUPERSEDED` and
start again. A retried commit of the live publish gets the same answer, and an
old one retried late can't roll the site back. Rolling back is the same switch
to an older publish id.

Each site's source is a git repo in Artifacts, `site-<site id>` in the `sites`
namespace (`src/services/source.service.ts`). Before a publish, the app asks
`POST /api/sites/:id/source`, which makes the repo on first use and answers
its remote with a write token for it alone (an hour), pushes the workspace's
source, and then starts the publish with `{ commit }`. The server checks the
repo has that commit and records it with the publish, so every version that
goes live can be forked from its source. Older apps start publishes without
a commit.

A fork is a new workspace made from a site's live version. The app asks
`POST /api/shared/:slug/fork`, which answers the site's `id` and its repo's
remote with a token that can only read it (an hour), the live version's
`commit`, and its `depth`: how many commits down `main` it is, 1 unless
publishes after it pushed their source and never went live. The app fetches
`main` that deep and checks the commit out. Anyone signed in can, whoever's
the site is: a link to a site is a link to its source, which the app's
Publish panel tells the person publishing. A version whose source wasn't kept
answers `409 NOT_FORKABLE`, and `GET /api/sites` says which are (`forkable`).
A fork's token is left to run out: publishing ends only the tokens that can
push, so a publish and a fork of the same site don't cut each other short.
`POST /api/sites/:id/fork` is the same fork for the site's owner alone,
behind `publish`: apps from before Open in Antidraw ask it.

### Open in Antidraw

The share page has an Open in Antidraw button: a link to `antidraw://s/<slug>`
(`@antidraw/shell`'s `src/shared/open-link.ts`), which opens the Mac app. The
app reads only the slug from it, and asks this server what's there:
`GET /api/shared/:slug` answers `{ site }` in the shape of `GET /api/sites`'s
entries, or `404 SITE_NOT_FOUND` for a slug with nothing live. The app shows
the site view-only, as it shows the account's own, and its Fork is the fork
above. Neither route is behind `publish`, and the first takes no sign-in: it
says only what the share page shows, and the site's id. `src/controllers/shared.controller.ts`
has both.

The app must know the link before the share page offers it, and this server
must have the routes before the app asks: this API (3) ships first, then the
app's release, then the share page (6). On a Mac without the app, or with one
from before, the button's link opens nothing, and the page says where to get
the app.

Nothing is deleted while publishing, so a site keeps every file and manifest
it was ever sent. To reclaim space, run `SiteStore.cleanup(siteId, { keep })`
by hand while nothing publishes to that site, keeping at least its live and
previous publishes.

### Preview images

Each version that goes live gets a picture of its canvas, for links to its
share page (`og:image`) and the app's dashboard
(`src/services/preview.service.ts`). The commit puts `{ siteId, publishId }` on
a queue (`antidraw-site-previews`); this Worker is its consumer too, and
`PREVIEW_DELAY_SECONDS` later it has [Browser Run](https://developers.cloudflare.com/browser-run/)
take a screenshot of the share page's picture view,
`antidraw.com/s/<slug>?shot=1`: the canvas alone, on the part of it worth
showing, which marks itself `[data-frames-ready]` once its frames have
rendered (`@antidraw/share-page`'s `src/shot.ts`). The picture, 1200×630 at
2x, is stored with the publish (`SiteStore.putPreview`), and the site Worker
serves the live version's at `<slug>.antidraw.app/_antidraw/og.jpg`.

Nothing outside reaches the capture: there is no route for it, and the
address photographed is built from the site's slug. A publish that is no
longer live, or already has its picture, is skipped. A picture that can't be
taken is tried again three times, further apart each time, and then given
up: the site keeps the last version's picture, or none, until its next
publish.

The share page must know `?shot` before this Worker asks for it: deployed the
other way round, every picture times out waiting for the mark. So the first
deploy with preview images runs Deploy's steps out of their order: 1b (the
queue), then 6 (the share page), 5 (the site Worker) and 3 (this Worker).

Locally the queue is in wrangler's state and the browser is a Chrome on this
machine (wrangler 4.168 or later; it downloads one the first time), so a publish to a local
server is photographed from the share page's dev server
(`npm run dev -w @antidraw/share-page`); without that running, the picture
fails and is given up.

A site published before this has no picture until it's published again. To
give it one without that, send its message by hand, from the dashboard
(Queues → `antidraw-site-previews` → Send message) or over HTTP with a token
that has `Queues Edit`:

```sh
# The sites with a version live, and that version.
npx wrangler d1 execute antidraw --remote --command "select id, slug, live_publish_id from site where live_publish_id is not null"
curl -XPOST -H "Authorization: Bearer <token>" \
  "https://api.cloudflare.com/client/v4/accounts/<account id>/queues/<queue id>/messages" \
  --data '{ "body": { "siteId": "<id>", "publishId": "<live_publish_id>" } }'
```

## Feature flags

Features that aren't ready for everyone launch behind
[Flagship](https://developers.cloudflare.com/flagship/) flags (the `FLAGS`
binding, `src/lib/features.ts`), so they can be turned on for a few users,
and off again, without a deploy. Both flags live in one Flagship app, bound
by this Worker and `@antidraw/site-worker`.

| Flag            | Default | Read by         | Asked with | If it can't be read |
| --------------- | ------- | --------------- | ---------- | ------------------- |
| `publish`       | off     | this API        | `userId`   | off (fails closed)  |
| `sites-serving` | on      | the site Worker | `slug`     | on (fails open)     |

- **`publish`** gates every `/api/sites` route. A signed-in user it doesn't
  let in gets `403` with `PUBLISH_DISABLED` ("Publishing isn't available
  yet."); one who isn't signed in still gets the `401` first. Testers are let
  in with a rule on `userId` (`user.id`). Apps that predate the flag show
  Publish anyway and report the refusal as a plain error; newer ones hide it.
- **`sites-serving`** is the emergency switch: off, every site answers a
  `503` page, before its slug is even looked up. A rule on `slug` takes one
  site down.

The app reads them from `GET /api/features` → `{ "features": { "publish": bool } }`
(everyone; rules on `userId` don't apply; `cache-control: no-store`) and from
`GET /api/me`, which answers `{ user, features }` for the signed-in user.

```sh
# Let testers publish, while it stays off for everyone else.
npx wrangler flagship flags update <APP_ID> publish --add-rule "serve=on; when=userId in [<user id>,<user id>]" --remote

# Turn publishing off for everyone, testers included. `set --variation off`
# alone keeps the rules, so it wouldn't stop anyone a rule lets in; `disable`
# serves the default, which for publish is off, and ignores the rules.
npx wrangler flagship flags disable <APP_ID> publish --remote

# Take every site down. `set`, not `disable`: a disabled flag serves its
# default variation, which for sites-serving is on.
npx wrangler flagship flags set <APP_ID> sites-serving --variation off --remote
# One site.
npx wrangler flagship flags update <APP_ID> sites-serving --add-rule "serve=off; when=slug equals <slug>" --remote
```

Locally, `wrangler dev` reads a local flag store in `.wrangler/state`, which
the site Worker's `npm run dev` shares. It starts empty, so `publish` is off
(and the app hides Publish) until it's seeded, from `packages/server`:

```sh
npx wrangler flagship flags create <APP_ID> publish --local
npx wrangler flagship flags set <APP_ID> publish --variation on --local
# or copy the real app's flags: npx wrangler flagship flags pull <APP_ID>
```

The shell shows Publish whatever the server says with `ANTIDRAW_SHOW_PUBLISH=1`,
for signing in as a tester while the flag is off for everyone.

## Deploy (needs a Cloudflare login)

Three Workers: this API at `api.antidraw.com`, `@antidraw/site-worker`, which
serves published sites at `<slug>.antidraw.app`, and `@antidraw/share-page` at
`antidraw.com/s/*`. The API and the site Worker share the D1 database
`antidraw` (its id is in both `wrangler.jsonc` files) and the R2 bucket
`antidraw-sites`. Everything below has been done once (step 2b's Flagship app
is `9abbf580-f788-44c2-8676-4544595e70c9`), except step 1b, which came with
preview images; it is here for a fresh account or a rebuild. The steps are in
the order a fresh account needs. On one that has them all, a change to more
than one Worker ships in the order the change says: preview images ship
share page (6), site Worker (5), then this API (3), with 1b before them all
(Publishing → Preview images).

```sh
npx wrangler login

# 1. The D1 database and the bucket. Put the printed database_id into
#    wrangler.jsonc here and in packages/site-worker/wrangler.jsonc.
#    Artifacts (Workers Paid) needs nothing made: the `sites` namespace
#    appears with its first repo.
npx wrangler d1 create antidraw
npx wrangler r2 bucket create antidraw-sites

# 1b. The queue preview images are asked for on (Publishing → Preview
#     images). The deploy refuses a Worker whose queue doesn't exist. Browser
#     Run needs nothing made.
npx wrangler queues create antidraw-site-previews

# 2. Apply migrations to the remote database (from packages/server).
npm run db:migrate

# 2b. The Flagship app and its two flags. Put the app's id into
#     wrangler.jsonc here and in packages/site-worker/wrangler.jsonc (both
#     the top level and env.dev), in place of REPLACE_WITH_FLAGSHIP_APP_ID.
npx wrangler flagship apps create antidraw
npx wrangler flagship flags create <APP_ID> publish --remote
npx wrangler flagship flags create <APP_ID> sites-serving --default on --remote

# 3. Ship the API with its secrets. The Worker checks BETTER_AUTH_SECRET at
#    startup, and Cloudflare validates startup on deploy, so the first deploy
#    must carry the secrets: a JSON or .env file with BETTER_AUTH_SECRET
#    (openssl rand -base64 32), GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.
#    Delete the file afterwards. Later deploys keep the secrets.
npx wrangler deploy --secrets-file <file>
#    BETTER_AUTH_URL (https://api.antidraw.com) is a plain var in
#    wrangler.jsonc, and the deploy attaches the api.antidraw.com custom
#    domain (its DNS record and certificate) from `routes`.

# 4. Google Cloud Console: add https://api.antidraw.com/api/auth/callback/google
#    to the OAuth client's authorized redirect URIs.

# 5. Serve sites. The antidraw.app zone needs a proxied wildcard DNS record
#    (`* AAAA 100::`), and the `*.antidraw.app/*` route must be free: if
#    another Worker holds it, remove that route first (the deploy refuses
#    otherwise). Then, from the repo root:
npm run deploy:sites

# 6. Serve share pages. antidraw.com needs a proxied DNS record for the route
#    to receive traffic (`antidraw.com AAAA 100::` while nothing else serves
#    the apex). Then:
npm run deploy -w @antidraw/share-page
```

## Next step

Publishing: a Worker endpoint behind `requireSession` that the shell's Publish
button calls through main.
