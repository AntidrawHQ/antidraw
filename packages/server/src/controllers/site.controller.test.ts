import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHttpTransport, uploadSite } from "@antidraw/site-upload/client";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startServer, type TestServer } from "../test/harness";

// The publish flow end to end, against the real Worker with local D1 and R2:
// the app's upload client talks to these routes as it will in production.

let server: TestServer;
let dirs: string[] = [];
beforeAll(async () => {
  server = await startServer();
}, 60_000);
afterAll(async () => {
  await server?.close();
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

type User = { userId: string; authorization: string };

const post = (user: User | null, path: string, body?: unknown) =>
  server.fetch(path, {
    method: "POST",
    headers: {
      ...(user && { authorization: user.authorization }),
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const createSite = async (user: User, title = "My Canvas") => {
  const res = await post(user, "/api/sites", { title });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; slug: string; url: string };
};

/** As if the app had pushed the site's source: answers a commit its repo has. */
const pushSource = async (user: User, siteId: string, commit = "c".repeat(40)) => {
  await post(user, `/api/sites/${siteId}/source`);
  await server.artifacts.pushed(`site-${siteId}`, commit);
  return commit;
};

const startPublish = async (user: User, siteId: string) => {
  const res = await post(user, `/api/sites/${siteId}/publishes`, { commit: await pushSource(user, siteId) });
  expect(res.status).toBe(201);
  return (await res.json()) as { publishId: string; uploadUrl: string };
};

const siteDir = async (files: Record<string, string>) => {
  const dir = await mkdtemp(join(tmpdir(), "antidraw-site-"));
  dirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  }
  return dir;
};

const upload = (user: User, uploadUrl: string, dir: string) =>
  uploadSite({
    dir,
    transport: createHttpTransport({ baseUrl: uploadUrl, headers: { authorization: user.authorization } }),
    maxAttempts: 1,
  });

/**
 * Every key stored for the site, relative to its root, files and plans by
 * kind. Without its preview images, which arrive on their own time.
 */
const stored = async (siteId: string) => {
  const prefix = `sites/${siteId}/`;
  const { objects } = await server.env.SITES.list({ prefix });
  return objects
    .map((object) => object.key.slice(prefix.length))
    .filter((key) => !key.startsWith("p/"))
    .map((key) => key.replace(/^(f|m)\/.*/, "$1/…"))
    .sort();
};

const sha256 = (content: string) => createHash("sha256").update(content).digest("hex");

/** What the site's row says is live. */
const liveOf = (siteId: string) =>
  server.env.DB.prepare("SELECT live_publish_id AS live, previous_publish_id AS previous, seq FROM site WHERE id = ?")
    .bind(siteId)
    .first<{ live: string | null; previous: string | null; seq: number }>();

/** Plans one file for a publish and uploads it, without committing. */
const prepare = async (user: User, siteId: string, publishId: string, content: string) => {
  const base = `/api/sites/${siteId}/publishes/${publishId}`;
  const planned = await post(user, `${base}/plan`, { v: 1, files: { "index.html": { h: sha256(content), s: content.length } } });
  expect(planned.status).toBe(200);
  const put = await server.fetch(`${base}/files/${sha256(content)}`, {
    method: "PUT",
    headers: { authorization: user.authorization },
    body: content,
  });
  expect(put.status).toBe(200);
};

const commit = (user: User, siteId: string, publishId: string) =>
  post(user, `/api/sites/${siteId}/publishes/${publishId}/commit`, {}).then(answer);

/** Status and JSON body, for snapshots. */
// `any`: tests read fields off the body.
const answer = async (res: Response): Promise<{ status: number; body: any }> => ({
  status: res.status,
  body: await res.json(),
});

/**
 * Deep copy for snapshots: each value in `names` becomes its label, the test
 * server's address becomes http://server, and any other UUID becomes <id1>,
 * <id2>… in order of appearance.
 */
const readable = <T>(value: T, names: Record<string, string> = {}): T => {
  let text = JSON.stringify(value).replaceAll(server.url.origin, "http://server");
  for (const [raw, label] of Object.entries(names)) text = text.replaceAll(raw, label);
  const ids = new Map<string, string>();
  text = text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => {
    if (!ids.has(id)) ids.set(id, `<id${ids.size + 1}>`);
    return ids.get(id)!;
  });
  return JSON.parse(text);
};

describe("POST /api/sites", () => {
  it("names the site after its title, and suffixes the name when it's taken", async () => {
    const user = await server.signIn();
    const first = await answer(await post(user, "/api/sites", { title: "Paper Shaders" }));
    const second = await answer(await post(user, "/api/sites", { title: "Paper Shaders" }));
    const suffix = second.body.slug.slice(-6);

    expect(suffix).toMatch(/^[a-z0-9]{6}$/);
    expect(readable({ first, second }, { [suffix]: "<random>" })).toMatchInlineSnapshot(`
      {
        "first": {
          "body": {
            "id": "<id1>",
            "slug": "paper-shaders",
            "url": "https://share.test/s/paper-shaders",
          },
          "status": 201,
        },
        "second": {
          "body": {
            "id": "<id2>",
            "slug": "paper-shaders-<random>",
            "url": "https://share.test/s/paper-shaders-<random>",
          },
          "status": 201,
        },
      }
    `);
  });

  it("gives a random name to a reserved or unspellable title", async () => {
    const user = await server.signIn();
    const slugs = await Promise.all(
      ["Admin", "日本語 😀"].map(async (title) => (await createSite(user, title)).slug),
    );
    expect(slugs.map((slug) => slug.replace(/[a-z0-9]{6}$/, "<random>"))).toMatchInlineSnapshot(`
      [
        "admin-<random>",
        "<random>",
      ]
    `);
  });

  it("shortens a long title's slug, leaving room for a suffix", async () => {
    const user = await server.signIn();
    const title = `${"long ".repeat(20)}title`;
    const first = (await createSite(user, title)).slug;
    const second = (await createSite(user, title)).slug;
    expect({ first, second: second.replace(/[a-z0-9]{6}$/, "<random>"), lengths: [first.length, second.length] })
      .toMatchInlineSnapshot(`
        {
          "first": "long-long-long-long-long-long-long-long-long-long-long",
          "lengths": [
            54,
            61,
          ],
          "second": "long-long-long-long-long-long-long-long-long-long-long-<random>",
        }
      `);
  });

  it("takes only a bearer token, never a cookie", async () => {
    const user = await server.signIn();
    const cookie = `better-auth.session_token=${user.authorization.slice("Bearer ".length)}`;
    // The cookie is a working session: routes that take cookies accept it.
    expect((await server.fetch("/api/me", { headers: { cookie } })).status).toBe(200);

    const res = await server.fetch("/api/sites", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ title: "x" }),
    });
    expect(await answer(res)).toMatchInlineSnapshot(`
      {
        "body": {
          "error": {
            "code": "UNAUTHORIZED",
            "message": "Sign in required",
          },
        },
        "status": 401,
      }
    `);
  });

  it("refuses a missing title", async () => {
    const res = await post(await server.signIn(), "/api/sites", { title: "  " });
    expect(await answer(res)).toMatchInlineSnapshot(`
      {
        "body": {
          "error": {
            "code": "INVALID_REQUEST",
            "message": "Body must be { title: string }",
          },
        },
        "status": 400,
      }
    `);
  });
});

describe("publishing", () => {
  it("uploads a folder with the app's client and goes live", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    const started = await answer(
      await post(user, `/api/sites/${site.id}/publishes`, { commit: await pushSource(user, site.id) }),
    );
    const { publishId, uploadUrl } = started.body;
    const names = { [site.id]: "<site>", [publishId]: "<publish>" };
    expect(readable(started, names)).toMatchInlineSnapshot(`
      {
        "body": {
          "publishId": "<publish>",
          "uploadUrl": "http://server/api/sites/<site>/publishes/<publish>",
        },
        "status": 201,
      }
    `);

    const dir = await siteDir({ "index.html": "<h1>hi</h1>", "assets/app.js": "console.log(1)" });
    const { commit: committed, uploadedFiles } = await upload(user, uploadUrl, dir);
    const live = await liveOf(site.id);
    // The client lost the answer and retries: same result.
    const retried = await commit(user, site.id, publishId);
    expect(readable({ commit: committed, uploadedFiles, live, retried }, names)).toMatchInlineSnapshot(`
      {
        "commit": {
          "alreadyCommitted": false,
          "previous": null,
          "publishId": "<publish>",
        },
        "live": {
          "live": "<publish>",
          "previous": null,
          "seq": 1,
        },
        "retried": {
          "body": {
            "alreadyCommitted": true,
            "previous": null,
            "publishId": "<publish>",
          },
          "status": 200,
        },
        "uploadedFiles": 2,
      }
    `);
  });

  it("uploads only what changed on the next publish", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    const first = await startPublish(user, site.id);
    await upload(user, first.uploadUrl, await siteDir({ "index.html": "v1", "big.js": "same" }));

    const second = await startPublish(user, site.id);
    const result = await upload(user, second.uploadUrl, await siteDir({ "index.html": "v2", "big.js": "same" }));
    const names = { [first.publishId]: "<first>", [second.publishId]: "<second>" };
    expect(readable({ uploadedFiles: result.uploadedFiles, commit: result.commit }, names)).toMatchInlineSnapshot(`
      {
        "commit": {
          "alreadyCommitted": false,
          "previous": "<first>",
          "publishId": "<second>",
        },
        "uploadedFiles": 1,
      }
    `);
  });

  it("lets publishes overlap: the first to commit goes live, and the other is refused", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    const slow = await startPublish(user, site.id);
    const fast = await startPublish(user, site.id);
    await prepare(user, site.id, slow.publishId, "slow");
    const { commit: committed } = await upload(user, fast.uploadUrl, await siteDir({ "index.html": "fast" }));
    const late = await commit(user, site.id, slow.publishId);
    const names = { [slow.publishId]: "<slow>", [fast.publishId]: "<fast>" };
    expect(readable({ committed, late, live: await liveOf(site.id) }, names)).toMatchInlineSnapshot(`
      {
        "committed": {
          "alreadyCommitted": false,
          "previous": null,
          "publishId": "<fast>",
        },
        "late": {
          "body": {
            "error": {
              "code": "SUPERSEDED",
              "details": {
                "live": "<fast>",
              },
              "message": "Publish <fast> went live after <slow> started",
            },
          },
          "status": 409,
        },
        "live": {
          "live": "<fast>",
          "previous": null,
          "seq": 1,
        },
      }
    `);
  });

  it("lets exactly one of two commits at the same moment go live", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    const a = await startPublish(user, site.id);
    const b = await startPublish(user, site.id);
    await prepare(user, site.id, a.publishId, "a");
    await prepare(user, site.id, b.publishId, "b");
    const [ca, cb] = await Promise.all([commit(user, site.id, a.publishId), commit(user, site.id, b.publishId)]);
    const winner = ca.status === 200 ? a.publishId : b.publishId;
    const names = { [winner]: "<winner>", [winner === a.publishId ? b.publishId : a.publishId]: "<loser>" };
    expect(
      readable({ statuses: [ca.status, cb.status].sort(), live: await liveOf(site.id) }, names),
    ).toMatchInlineSnapshot(`
      {
        "live": {
          "live": "<winner>",
          "previous": null,
          "seq": 1,
        },
        "statuses": [
          200,
          409,
        ],
      }
    `);
  });

  it("never lets a late retry roll the site back, and records the version before", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    const first = await startPublish(user, site.id);
    await upload(user, first.uploadUrl, await siteDir({ "index.html": "v1" }));
    const second = await startPublish(user, site.id);
    await upload(user, second.uploadUrl, await siteDir({ "index.html": "v2" }));
    // first's commit went through but its answer was lost; the client retries now.
    const retried = await commit(user, site.id, first.publishId);
    const names = { [first.publishId]: "<first>", [second.publishId]: "<second>" };
    expect(readable({ retried, live: await liveOf(site.id) }, names)).toMatchInlineSnapshot(`
      {
        "live": {
          "live": "<second>",
          "previous": "<first>",
          "seq": 2,
        },
        "retried": {
          "body": {
            "error": {
              "code": "SUPERSEDED",
              "details": {
                "live": "<second>",
              },
              "message": "Publish <second> went live after <first> started",
            },
          },
          "status": 409,
        },
      }
    `);
  });

  it("refuses to commit, on another site, a publish started on this one", async () => {
    const user = await server.signIn();
    const started = await createSite(user, "started here");
    const other = await createSite(user, "committed there");
    const { publishId } = await startPublish(user, started.id);
    await prepare(user, other.id, publishId, "x");
    const names = { [publishId]: "<publish>", [other.id]: "<other>" };
    expect(
      readable({ commit: await commit(user, other.id, publishId), other: await liveOf(other.id) }, names),
    ).toMatchInlineSnapshot(`
      {
        "commit": {
          "body": {
            "error": {
              "code": "NOT_FOUND",
              "message": "No publish <publish> was started for this site",
            },
          },
          "status": 404,
        },
        "other": {
          "live": null,
          "previous": null,
          "seq": 0,
        },
      }
    `);
  });

  it("refuses to commit a publish that was planned but never started", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    await prepare(user, site.id, "made-up", "x");
    expect({ commit: await commit(user, site.id, "made-up"), live: await liveOf(site.id) }).toMatchInlineSnapshot(`
      {
        "commit": {
          "body": {
            "error": {
              "code": "NOT_FOUND",
              "message": "No publish made-up was started for this site",
            },
          },
          "status": 404,
        },
        "live": {
          "live": null,
          "previous": null,
          "seq": 0,
        },
      }
    `);
  });

  it("deletes nothing, even files no version needs any more", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    // A plan made two hours ago and never committed: past cleanup's one-hour
    // grace, so a cleanup not keeping it would delete it at once.
    const stale = `sites/${site.id}/m/stale.json`;
    await server.env.SITES.put(stale, "{}", { customMetadata: { createdAt: String(Date.now() - 2 * 60 * 60 * 1000) } });
    // Then two publishes, the second replacing the first's only file.
    for (const version of ["v1", "v2"]) {
      const { uploadUrl } = await startPublish(user, site.id);
      await upload(user, uploadUrl, await siteDir({ "index.html": version }));
    }
    expect({ stalePlanKept: (await server.env.SITES.head(stale)) !== null, stored: await stored(site.id) })
      .toMatchInlineSnapshot(`
        {
          "stalePlanKept": true,
          "stored": [
            "f/…",
            "f/…",
            "m/…",
            "m/…",
            "m/…",
          ],
        }
      `);
  });

  it("hides one user's sites from another", async () => {
    const owner = await server.signIn();
    const other = await server.signIn();
    const site = await createSite(owner);
    const { publishId } = await startPublish(owner, site.id);

    const start = await post(other, `/api/sites/${site.id}/publishes`);
    const plan = await post(other, `/api/sites/${site.id}/publishes/${publishId}/plan`, { v: 1, files: {} });
    expect({ start: await answer(start), plan: await answer(plan), stored: await stored(site.id) }).toMatchInlineSnapshot(`
      {
        "plan": {
          "body": {
            "error": {
              "code": "SITE_NOT_FOUND",
              "message": "No such site",
            },
          },
          "status": 404,
        },
        "start": {
          "body": {
            "error": {
              "code": "SITE_NOT_FOUND",
              "message": "No such site",
            },
          },
          "status": 404,
        },
        "stored": [],
      }
    `);
  });

  it("answers unknown sites, publishes and routes in the error envelope", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    const { publishId } = await startPublish(user, site.id);
    const base = `/api/sites/${site.id}/publishes`;
    const answers = {
      unknownSite: await answer(await post(user, `/api/sites/nope/publishes`)),
      unknownPublish: await answer(await post(user, `${base}/nope/commit`, {})),
      unknownRoute: await answer(await post(user, `${base}/${publishId}/nope`, {})),
    };
    expect(answers).toMatchInlineSnapshot(`
      {
        "unknownPublish": {
          "body": {
            "error": {
              "code": "NO_PLAN",
              "message": "No plan was recorded for publish nope",
            },
          },
          "status": 404,
        },
        "unknownRoute": {
          "body": {
            "error": {
              "code": "NOT_FOUND",
              "message": "Unknown upload route",
            },
          },
          "status": 404,
        },
        "unknownSite": {
          "body": {
            "error": {
              "code": "SITE_NOT_FOUND",
              "message": "No such site",
            },
          },
          "status": 404,
        },
      }
    `);
  });
});

describe("GET /api/sites", () => {
  const list = (user: User | null) =>
    server.fetch("/api/sites", { headers: { ...(user && { authorization: user.authorization }) } });

  /** Publishes one file to the site, and answers when it went live. */
  const publishOnce = async (user: User, siteId: string, content: string) => {
    const { publishId, uploadUrl } = await startPublish(user, siteId);
    await upload(user, uploadUrl, await siteDir({ "index.html": content }));
    const row = await server.env.DB.prepare("SELECT committed_at AS at FROM publish WHERE id = ?")
      .bind(publishId)
      .first<{ at: number }>();
    return row!.at;
  };

  it("lists the user's published sites, the latest published first, with each one's version", async () => {
    const user = await server.signIn();
    const first = await createSite(user, "First");
    const second = await createSite(user, "Second");
    // Made, never published: nothing to show.
    await createSite(user, "Draft");
    // Second goes live last, so it leads though it sorts after First by
    // title, slug and creation: the order can only come from the publishes.
    await publishOnce(user, second.id, "one");
    const firstAt = await publishOnce(user, first.id, "one");
    // A commit in the same millisecond would tie, and the tie goes by slug.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const secondAt = await publishOnce(user, second.id, "two");

    const listed = await answer(await list(user));
    expect(listed.body.sites.map((s: { publishedAt: number }) => s.publishedAt)).toEqual([secondAt, firstAt]);
    expect(secondAt).toBeGreaterThan(firstAt);
    for (const site of listed.body.sites) site.publishedAt = "<when>";
    expect(readable(listed, { [first.id]: "<first>", [second.id]: "<second>" })).toMatchInlineSnapshot(`
      {
        "body": {
          "sites": [
            {
              "filesUrl": "https://second.sites.test",
              "forkable": true,
              "id": "<second>",
              "publishedAt": "<when>",
              "slug": "second",
              "title": "Second",
              "url": "https://share.test/s/second",
              "version": 2,
            },
            {
              "filesUrl": "https://first.sites.test",
              "forkable": true,
              "id": "<first>",
              "publishedAt": "<when>",
              "slug": "first",
              "title": "First",
              "url": "https://share.test/s/first",
              "version": 1,
            },
          ],
        },
        "status": 200,
      }
    `);
  });

  it("lists only the user's own, and nothing to a user who has published nothing", async () => {
    const owner = await server.signIn();
    const other = await server.signIn();
    const site = await createSite(owner, "Mine");
    await publishOnce(owner, site.id, "one");

    expect({
      other: await answer(await list(other)),
      owner: (await answer(await list(owner))).body.sites.map((s: { slug: string }) => s.slug),
      signedOut: (await list(null)).status,
    }).toMatchInlineSnapshot(`
      {
        "other": {
          "body": {
            "sites": [],
          },
          "status": 200,
        },
        "owner": [
          "mine",
        ],
        "signedOut": 401,
      }
    `);
  });
});

describe("the site's source", () => {
  /** What the site's row and its publishes say about its source. */
  const sourceOf = async (siteId: string) => ({
    repo: (await server.env.DB.prepare("SELECT source_repo AS repo FROM site WHERE id = ?").bind(siteId).first<{
      repo: string | null;
    }>())!.repo,
    commits: (
      await server.env.DB.prepare("SELECT source_commit AS commit_ FROM publish WHERE site_id = ? ORDER BY created_at")
        .bind(siteId)
        .all<{ commit_: string | null }>()
    ).results.map((row) => row.commit_),
  });

  const A = "a".repeat(40);
  const B = "b".repeat(40);

  it("makes the site's repo on first use, and hands out a write token for it each time", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    await server.artifacts.takeCalls();
    const first = await answer(await post(user, `/api/sites/${site.id}/source`));
    const second = await answer(await post(user, `/api/sites/${site.id}/source`));
    const names = { [site.id]: "<site>" };
    expect(
      readable({ first, second, calls: await server.artifacts.takeCalls(), source: await sourceOf(site.id) }, names),
    ).toMatchInlineSnapshot(`
      {
        "calls": [
          "create site-<site> {"setDefaultBranch":"main"}",
          "get site-<site>",
          "listTokens site-<site>",
          "info site-<site>",
          "createToken site-<site> write 3600",
          "get site-<site>",
          "listTokens site-<site>",
          "revokeToken site-<site> token-1",
          "info site-<site>",
          "createToken site-<site> write 3600",
        ],
        "first": {
          "body": {
            "expiresAt": "2030-01-01T00:00:00.000Z",
            "remote": "https://artifacts.test/git/sites/site-<site>.git",
            "token": "art_test_write?expires=1893456000",
          },
          "status": 200,
        },
        "second": {
          "body": {
            "expiresAt": "2030-01-01T00:00:00.000Z",
            "remote": "https://artifacts.test/git/sites/site-<site>.git",
            "token": "art_test_write?expires=1893456000",
          },
          "status": 200,
        },
        "source": {
          "commits": [],
          "repo": "site-<site>",
        },
      }
    `);
  });

  it("uses the repo another first publish made a moment before", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    // The other request has made the repo but not yet recorded it.
    await server.artifacts.create(`site-${site.id}`);
    await server.artifacts.takeCalls();
    const answered = await post(user, `/api/sites/${site.id}/source`);
    expect(
      readable(
        { status: answered.status, calls: await server.artifacts.takeCalls(), source: await sourceOf(site.id) },
        { [site.id]: "<site>" },
      ),
    ).toMatchInlineSnapshot(`
      {
        "calls": [
          "create site-<site> {"setDefaultBranch":"main"}",
          "get site-<site>",
          "listTokens site-<site>",
          "info site-<site>",
          "createToken site-<site> write 3600",
        ],
        "source": {
          "commits": [],
          "repo": "site-<site>",
        },
        "status": 200,
      }
    `);
  });

  it("waits for a repo that's still being made", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    await server.artifacts.setCreating(`site-${site.id}`, 2);
    await server.artifacts.takeCalls();
    const answered = await post(user, `/api/sites/${site.id}/source`);
    expect(
      readable({ status: answered.status, calls: await server.artifacts.takeCalls() }, { [site.id]: "<site>" }),
    ).toMatchInlineSnapshot(`
      {
        "calls": [
          "create site-<site> {"setDefaultBranch":"main"}",
          "get site-<site>",
          "get site-<site>",
          "get site-<site>",
          "listTokens site-<site>",
          "info site-<site>",
          "createToken site-<site> write 3600",
        ],
        "status": 200,
      }
    `);
  });

  it("records the commit a publish was built from, and refuses one the repo doesn't have", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    const before = await answer(await post(user, `/api/sites/${site.id}/publishes`, { commit: A }));
    await post(user, `/api/sites/${site.id}/source`);
    await server.artifacts.pushed(`site-${site.id}`, A);
    const pushed = await post(user, `/api/sites/${site.id}/publishes`, { commit: A });
    const missing = await answer(await post(user, `/api/sites/${site.id}/publishes`, { commit: B }));
    const malformed = await answer(await post(user, `/api/sites/${site.id}/publishes`, { commit: "main" }));
    const none = await answer(await post(user, `/api/sites/${site.id}/publishes`));
    expect(
      readable(
        { before, pushed: pushed.status, missing, malformed, none, source: await sourceOf(site.id) },
        { [site.id]: "<site>", [A]: "<A>", [B]: "<B>" },
      ),
    ).toMatchInlineSnapshot(`
      {
        "before": {
          "body": {
            "error": {
              "code": "SOURCE_NOT_FOUND",
              "message": "The site's source has no commit <A>",
            },
          },
          "status": 409,
        },
        "malformed": {
          "body": {
            "error": {
              "code": "INVALID_REQUEST",
              "message": "Body must be { commit: a 40-character commit id }",
            },
          },
          "status": 400,
        },
        "missing": {
          "body": {
            "error": {
              "code": "SOURCE_NOT_FOUND",
              "message": "The site's source has no commit <B>",
            },
          },
          "status": 409,
        },
        "none": {
          "body": {
            "error": {
              "code": "INVALID_REQUEST",
              "message": "Body must be { commit: a 40-character commit id }",
            },
          },
          "status": 400,
        },
        "pushed": 201,
        "source": {
          "commits": [
            "<A>",
          ],
          "repo": "site-<site>",
        },
      }
    `);
  });

  it("ends the site's tokens when it hands out the next, and once a publish names its commit", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    const repo = `site-${site.id}`;
    // A publish that failed after getting its token, then one that pushes.
    await post(user, `/api/sites/${site.id}/source`);
    await post(user, `/api/sites/${site.id}/source`);
    const handedOut = await server.artifacts.tokens(repo);
    await server.artifacts.pushed(repo, A);
    await server.artifacts.takeCalls();
    const refused = await post(user, `/api/sites/${site.id}/publishes`, { commit: B });
    const afterRefused = await server.artifacts.takeCalls();
    const published = await post(user, `/api/sites/${site.id}/publishes`, { commit: A });
    expect(
      readable(
        {
          handedOut,
          refused: { status: refused.status, calls: afterRefused },
          published: { status: published.status, calls: await server.artifacts.takeCalls() },
          tokens: await server.artifacts.tokens(repo),
        },
        { [site.id]: "<site>", [A]: "<A>", [B]: "<B>" },
      ),
    ).toMatchInlineSnapshot(`
      {
        "handedOut": {
          "token-1": "revoked",
          "token-2": "active",
        },
        "published": {
          "calls": [
            "get site-<site>",
            "readCommit site-<site> <A>",
            "get site-<site>",
            "listTokens site-<site>",
            "revokeToken site-<site> token-2",
          ],
          "status": 201,
        },
        "refused": {
          "calls": [
            "get site-<site>",
            "readCommit site-<site> <B>",
          ],
          "status": 409,
        },
        "tokens": {
          "token-1": "revoked",
          "token-2": "revoked",
        },
      }
    `);
  });

  it("says so when Artifacts can't be reached", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    await post(user, `/api/sites/${site.id}/source`);
    await server.artifacts.setFailing(true);
    try {
      const source = await answer(await post(user, `/api/sites/${site.id}/source`));
      const publish = await answer(await post(user, `/api/sites/${site.id}/publishes`, { commit: A }));
      expect({ source, publish }).toMatchInlineSnapshot(`
        {
          "publish": {
            "body": {
              "error": {
                "code": "SOURCE_UNAVAILABLE",
                "message": "Couldn't reach the source storage; try again",
              },
            },
            "status": 502,
          },
          "source": {
            "body": {
              "error": {
                "code": "SOURCE_UNAVAILABLE",
                "message": "Couldn't reach the source storage; try again",
              },
            },
            "status": 502,
          },
        }
      `);
    } finally {
      await server.artifacts.setFailing(false);
    }
  });

  it("keeps a site's source from other users", async () => {
    const owner = await server.signIn();
    const other = await server.signIn();
    const site = await createSite(owner);
    await server.artifacts.takeCalls();
    const answered = await answer(await post(other, `/api/sites/${site.id}/source`));
    expect({ answered, calls: await server.artifacts.takeCalls() }).toMatchInlineSnapshot(`
      {
        "answered": {
          "body": {
            "error": {
              "code": "SITE_NOT_FOUND",
              "message": "No such site",
            },
          },
          "status": 404,
        },
        "calls": [],
      }
    `);
  });
});

describe("forking a site", () => {
  const A = "a".repeat(40);
  const B = "b".repeat(40);
  const C = "c".repeat(40);

  /** Pushes the commit to the site's source, and starts a publish built from it. */
  const startFrom = async (user: User, siteId: string, commit: string) => {
    await post(user, `/api/sites/${siteId}/source`);
    await server.artifacts.pushed(`site-${siteId}`, commit);
    const res = await post(user, `/api/sites/${siteId}/publishes`, { commit });
    expect(res.status).toBe(201);
    return (await res.json()) as { publishId: string; uploadUrl: string };
  };

  /** A version built from the commit, live. */
  const publishFrom = async (user: User, siteId: string, commit: string) => {
    const { uploadUrl } = await startFrom(user, siteId, commit);
    await upload(user, uploadUrl, await siteDir({ "index.html": commit }));
  };

  const fork = (user: User | null, siteId: string) => post(user, `/api/sites/${siteId}/fork`);

  it("answers the live version's commit, and a token that only reads the site's repo", async () => {
    const user = await server.signIn();
    const site = await createSite(user, "To Fork");
    await publishFrom(user, site.id, A);
    await publishFrom(user, site.id, B);
    await server.artifacts.takeCalls();
    const forked = await answer(await fork(user, site.id));
    expect(
      readable({ forked, calls: await server.artifacts.takeCalls() }, { [site.id]: "<site>", [A]: "<A>", [B]: "<B>" }),
    ).toMatchInlineSnapshot(`
      {
        "calls": [
          "get site-<site>",
          "log site-<site> main 50 0",
          "info site-<site>",
          "createToken site-<site> read 3600",
        ],
        "forked": {
          "body": {
            "commit": "<B>",
            "depth": 1,
            "expiresAt": "2030-01-01T00:00:00.000Z",
            "filesUrl": "https://to-fork.sites.test",
            "remote": "https://artifacts.test/git/sites/site-<site>.git",
            "title": "To Fork",
            "token": "art_test_read?expires=1893456000",
            "version": 2,
          },
          "status": 200,
        },
      }
    `);
  });

  it("says how far down main the live version is, when publishes after it never went live", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    await publishFrom(user, site.id, A);
    // Pushed, and its publish started, but never uploaded.
    await startFrom(user, site.id, B);
    // Pushed by a publish that got no further.
    await post(user, `/api/sites/${site.id}/source`);
    await server.artifacts.pushed(`site-${site.id}`, C);
    const { commit, depth, version } = (await answer(await fork(user, site.id))).body;
    expect({ commit: commit === A, depth, version }).toEqual({ commit: true, depth: 3, version: 1 });
  });

  it("leaves a publish's token alone, and a publish leaves a fork's", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    const repo = `site-${site.id}`;
    await publishFrom(user, site.id, A);
    // A publish that has its token and is pushing…
    await post(user, `/api/sites/${site.id}/source`);
    // …while the site is forked.
    await fork(user, site.id);
    const whileForking = await server.artifacts.tokens(repo);
    // The publish names its commit, and the next one starts.
    await server.artifacts.pushed(repo, B);
    await post(user, `/api/sites/${site.id}/publishes`, { commit: B });
    await post(user, `/api/sites/${site.id}/source`);
    expect(readable({ whileForking, after: await server.artifacts.tokens(repo) })).toMatchInlineSnapshot(`
      {
        "after": {
          "token-1": "revoked",
          "token-2": "revoked",
          "token-3": "active (read)",
          "token-4": "active",
        },
        "whileForking": {
          "token-1": "revoked",
          "token-2": "active",
          "token-3": "active (read)",
        },
      }
    `);
  });

  it("refuses a site with nothing live, and a version whose source wasn't kept", async () => {
    const user = await server.signIn();
    const draft = await createSite(user, "Draft");
    const old = await createSite(user, "Old");
    await publishFrom(user, old.id, A);
    // As a version published by an app from before the source was kept.
    await server.env.DB.prepare("UPDATE publish SET source_commit = NULL WHERE site_id = ?").bind(old.id).run();
    const lost = await createSite(user, "Lost");
    await publishFrom(user, lost.id, A);
    // The live version's commit isn't on main.
    await server.env.DB.prepare("UPDATE publish SET source_commit = ? WHERE site_id = ?").bind(B, lost.id).run();
    await server.artifacts.takeCalls();
    const listed = (await answer(
      await server.fetch("/api/sites", { headers: { authorization: user.authorization } }),
    )).body.sites.map(({ slug, forkable }: { slug: string; forkable: boolean }) => ({ slug, forkable }));
    expect({
      draft: await answer(await fork(user, draft.id)),
      old: await answer(await fork(user, old.id)),
      lost: await answer(await fork(user, lost.id)),
      listed,
      tokens: (await server.artifacts.takeCalls()).filter((call) => call.startsWith("createToken")),
    }).toMatchInlineSnapshot(`
      {
        "draft": {
          "body": {
            "error": {
              "code": "NOT_FORKABLE",
              "message": "This site has nothing published to fork",
            },
          },
          "status": 409,
        },
        "listed": [
          {
            "forkable": true,
            "slug": "lost",
          },
          {
            "forkable": false,
            "slug": "old",
          },
        ],
        "lost": {
          "body": {
            "error": {
              "code": "NOT_FORKABLE",
              "message": "Couldn't find this version's source. Publish the site again, then fork it.",
            },
          },
          "status": 409,
        },
        "old": {
          "body": {
            "error": {
              "code": "NOT_FORKABLE",
              "message": "This version's source wasn't kept. Publish the site again, then fork it.",
            },
          },
          "status": 409,
        },
        "tokens": [],
      }
    `);
  });

  it("keeps a site's source from other users, and from a caller who isn't signed in", async () => {
    const owner = await server.signIn();
    const other = await server.signIn();
    const site = await createSite(owner);
    await publishFrom(owner, site.id, A);
    await server.artifacts.takeCalls();
    expect({
      other: await answer(await fork(other, site.id)),
      signedOut: (await fork(null, site.id)).status,
      calls: await server.artifacts.takeCalls(),
    }).toMatchInlineSnapshot(`
      {
        "calls": [],
        "other": {
          "body": {
            "error": {
              "code": "SITE_NOT_FOUND",
              "message": "No such site",
            },
          },
          "status": 404,
        },
        "signedOut": 401,
      }
    `);
  });

  it("says so when Artifacts can't be reached", async () => {
    const user = await server.signIn();
    const site = await createSite(user);
    await publishFrom(user, site.id, A);
    await server.artifacts.setFailing(true);
    try {
      expect(await answer(await fork(user, site.id))).toMatchInlineSnapshot(`
        {
          "body": {
            "error": {
              "code": "SOURCE_UNAVAILABLE",
              "message": "Couldn't reach the source storage; try again",
            },
          },
          "status": 502,
        }
      `);
    } finally {
      await server.artifacts.setFailing(false);
    }
  });

  // By its slug, as the share page's Open in Antidraw has it
  // (shared.controller.ts): someone else's site.
  describe("by its slug", () => {
    const shared = (slug: string) => server.fetch(`/api/shared/${slug}`).then(answer);
    const forkShared = (user: User | null, slug: string) => post(user, `/api/shared/${slug}/fork`);

    it("says what's live to anyone, signed in or not", async () => {
      const owner = await server.signIn();
      const site = await createSite(owner, "Shared Canvas");
      await publishFrom(owner, site.id, A);
      const found = await shared(site.slug);
      const { publishedAt } = found.body.site;
      expect(Math.abs(Date.now() - publishedAt)).toBeLessThan(60_000);
      expect(readable(found, { [site.id]: "<site>", [String(publishedAt)]: '"<when>"' })).toMatchInlineSnapshot(`
        {
          "body": {
            "site": {
              "filesUrl": "https://shared-canvas.sites.test",
              "forkable": true,
              "id": "<site>",
              "publishedAt": "<when>",
              "slug": "shared-canvas",
              "title": "Shared Canvas",
              "url": "https://share.test/s/shared-canvas",
              "version": 1,
            },
          },
          "status": 200,
        }
      `);
    });

    it("lets anyone signed in fork it, with a token that only reads", async () => {
      const owner = await server.signIn();
      const visitor = await server.signIn();
      const site = await createSite(owner, "Open Me");
      await publishFrom(owner, site.id, A);
      await server.artifacts.takeCalls();
      const forked = await answer(await forkShared(visitor, site.slug));
      expect(
        readable({ forked, calls: await server.artifacts.takeCalls() }, { [site.id]: "<site>", [A]: "<A>" }),
      ).toMatchInlineSnapshot(`
        {
          "calls": [
            "get site-<site>",
            "log site-<site> main 50 0",
            "info site-<site>",
            "createToken site-<site> read 3600",
          ],
          "forked": {
            "body": {
              "commit": "<A>",
              "depth": 1,
              "expiresAt": "2030-01-01T00:00:00.000Z",
              "filesUrl": "https://open-me.sites.test",
              "id": "<site>",
              "remote": "https://artifacts.test/git/sites/site-<site>.git",
              "title": "Open Me",
              "token": "art_test_read?expires=1893456000",
              "version": 1,
            },
            "status": 200,
          },
        }
      `);
    });

    it("asks for sign-in to fork, and knows no site that isn't live", async () => {
      const owner = await server.signIn();
      const visitor = await server.signIn();
      const site = await createSite(owner, "Live One");
      await publishFrom(owner, site.id, A);
      const draft = await createSite(owner, "Never Published");
      await server.artifacts.takeCalls();
      expect({
        signedOut: await answer(await forkShared(null, site.slug)),
        draft: await shared(draft.slug),
        draftFork: await answer(await forkShared(visitor, draft.slug)),
        missing: await shared("no-such-site"),
        missingFork: await answer(await forkShared(visitor, "no-such-site")),
        calls: await server.artifacts.takeCalls(),
      }).toMatchInlineSnapshot(`
        {
          "calls": [],
          "draft": {
            "body": {
              "error": {
                "code": "SITE_NOT_FOUND",
                "message": "No such site",
              },
            },
            "status": 404,
          },
          "draftFork": {
            "body": {
              "error": {
                "code": "SITE_NOT_FOUND",
                "message": "No such site",
              },
            },
            "status": 404,
          },
          "missing": {
            "body": {
              "error": {
                "code": "SITE_NOT_FOUND",
                "message": "No such site",
              },
            },
            "status": 404,
          },
          "missingFork": {
            "body": {
              "error": {
                "code": "SITE_NOT_FOUND",
                "message": "No such site",
              },
            },
            "status": 404,
          },
          "signedOut": {
            "body": {
              "error": {
                "code": "UNAUTHORIZED",
                "message": "Sign in required",
              },
            },
            "status": 401,
          },
        }
      `);
    });

    it("refuses a version whose source wasn't kept, and says so beforehand", async () => {
      const owner = await server.signIn();
      const visitor = await server.signIn();
      const site = await createSite(owner, "Old One");
      await publishFrom(owner, site.id, A);
      await server.env.DB.prepare("UPDATE publish SET source_commit = NULL WHERE site_id = ?").bind(site.id).run();
      expect({
        forkable: (await shared(site.slug)).body.site.forkable,
        forked: await answer(await forkShared(visitor, site.slug)),
      }).toMatchInlineSnapshot(`
        {
          "forkable": false,
          "forked": {
            "body": {
              "error": {
                "code": "NOT_FORKABLE",
                "message": "This version's source wasn't kept. Publish the site again, then fork it.",
              },
            },
            "status": 409,
          },
        }
      `);
    });

    it("works for people who can't publish", async () => {
      const owner = await server.signIn();
      const visitor = await server.signIn();
      const site = await createSite(owner, "For Everyone");
      await publishFrom(owner, site.id, A);
      await server.flags.set("publish", { users: [owner.userId] });
      try {
        expect({
          theirOwn: (await post(visitor, "/api/sites", { title: "x" })).status,
          shown: (await shared(site.slug)).status,
          forked: (await forkShared(visitor, site.slug)).status,
        }).toEqual({ theirOwn: 403, shown: 200, forked: 200 });
      } finally {
        await server.flags.set("publish", true);
      }
    });
  });
});

describe("with publishing off", () => {
  // The harness starts with it on (see startServer).
  afterEach(async () => {
    await server.flags.setFailing(false);
    await server.flags.set("publish", true);
  });

  it("refuses every site route, but still asks for sign-in first", async () => {
    const user = await server.signIn();
    // Made, and a publish started, while it was on.
    const site = await createSite(user);
    const { publishId } = await startPublish(user, site.id);
    await server.flags.set("publish", false);

    const base = `/api/sites/${site.id}/publishes/${publishId}`;
    const content = "<h1>hi</h1>";
    const statuses = {
      list: (await server.fetch("/api/sites", { headers: { authorization: user.authorization } })).status,
      create: (await post(user, "/api/sites", { title: "x" })).status,
      source: (await post(user, `/api/sites/${site.id}/source`)).status,
      fork: (await post(user, `/api/sites/${site.id}/fork`)).status,
      start: (await post(user, `/api/sites/${site.id}/publishes`, { commit: "c".repeat(40) })).status,
      plan: (await post(user, `${base}/plan`, { v: 1, files: { "index.html": { h: sha256(content), s: content.length } } }))
        .status,
      file: (
        await server.fetch(`${base}/files/${sha256(content)}`, {
          method: "PUT",
          headers: { authorization: user.authorization },
          body: content,
        })
      ).status,
      commit: (await post(user, `${base}/commit`, {})).status,
      signedOut: (await post(null, "/api/sites", { title: "x" })).status,
    };
    expect({
      refused: await answer(await post(user, "/api/sites", { title: "x" })),
      statuses,
      stored: await stored(site.id),
      live: await liveOf(site.id),
    }).toMatchInlineSnapshot(`
      {
        "live": {
          "live": null,
          "previous": null,
          "seq": 0,
        },
        "refused": {
          "body": {
            "error": {
              "code": "PUBLISH_DISABLED",
              "message": "Publishing isn't available yet.",
            },
          },
          "status": 403,
        },
        "statuses": {
          "commit": 403,
          "create": 403,
          "file": 403,
          "fork": 403,
          "list": 403,
          "plan": 403,
          "signedOut": 401,
          "source": 403,
          "start": 403,
        },
        "stored": [],
      }
    `);
  });

  it("lets in only the users the flag lists", async () => {
    const tester = await server.signIn();
    const other = await server.signIn();
    await server.flags.set("publish", { users: [tester.userId] });
    expect({
      tester: (await post(tester, "/api/sites", { title: "x" })).status,
      other: (await post(other, "/api/sites", { title: "x" })).status,
    }).toMatchInlineSnapshot(`
      {
        "other": 403,
        "tester": 201,
      }
    `);
  });

  it("stays off when the flag can't be read", async () => {
    const user = await server.signIn();
    await server.flags.setFailing(true);
    expect((await post(user, "/api/sites", { title: "x" })).status).toBe(403);
  });
});

describe("which features are on", () => {
  afterEach(() => server.flags.set("publish", true));

  const features = async (user?: User) => {
    const res = await server.fetch(
      user ? "/api/me" : "/api/features",
      user ? { headers: { authorization: user.authorization } } : {},
    );
    const { features } = (await res.json()) as { features: unknown };
    return { status: res.status, cache: res.headers.get("cache-control"), features };
  };

  it("answers for everyone at /api/features, and for the user at /api/me", async () => {
    const tester = await server.signIn();
    const other = await server.signIn();
    await server.flags.set("publish", { users: [tester.userId] });
    const listed = { everyone: await features(), tester: await features(tester), other: await features(other) };
    await server.flags.set("publish", true);
    expect({ listed, on: await features() }).toMatchInlineSnapshot(`
      {
        "listed": {
          "everyone": {
            "cache": "no-store",
            "features": {
              "publish": false,
            },
            "status": 200,
          },
          "other": {
            "cache": null,
            "features": {
              "publish": false,
            },
            "status": 200,
          },
          "tester": {
            "cache": null,
            "features": {
              "publish": true,
            },
            "status": 200,
          },
        },
        "on": {
          "cache": "no-store",
          "features": {
            "publish": true,
          },
          "status": 200,
        },
      }
    `);
  });
});

describe("preview images", () => {
  /** The picture stored for a publish, once it's there. */
  const preview = async (siteId: string, publishId: string) => {
    const key = `sites/${siteId}/p/${publishId}.jpg`;
    for (let waited = 0; waited < 10_000; waited += 50) {
      const object = await server.env.SITES.get(key);
      if (object) return { text: await object.text(), type: object.httpMetadata?.contentType };
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`No preview of ${publishId} was stored`);
  };

  /** A site with one publish live, from one file. */
  const publishOne = async (user: User, title: string) => {
    const site = await createSite(user, title);
    const { publishId } = await startPublish(user, site.id);
    await prepare(user, site.id, publishId, `<h1>${title}</h1>`);
    expect((await commit(user, site.id, publishId)).status).toBe(200);
    return { ...site, publishId };
  };

  /** The screenshots asked for of one site's page since the last call. */
  const shotsOf = async (slug: string) =>
    (await server.browser.takeShots()).filter((shot) => shot.url?.includes(`/s/${slug}?`));

  it("takes a picture of a publish that goes live, of its share page's picture view", async () => {
    const user = await server.signIn();
    const site = await publishOne(user, "Photographed");
    expect(await preview(site.id, site.publishId)).toEqual({
      text: `a picture of https://share.test/s/${site.slug}?shot=1`,
      type: "image/jpeg",
    });
    const shots = await shotsOf(site.slug);
    expect(shots).toHaveLength(1);
    expect(shots[0]).toMatchObject({
      viewport: { width: 1200, height: 630, deviceScaleFactor: 2 },
      waitForSelector: { selector: "[data-frames-ready]" },
      screenshotOptions: { type: "jpeg" },
      cacheTTL: 0,
    });
  });

  it("tries again when the picture can't be taken, and takes one publish's only once", async () => {
    const user = await server.signIn();
    await server.browser.setFailing(1);
    const site = await publishOne(user, "Second try");
    await preview(site.id, site.publishId);
    expect(await shotsOf(site.slug)).toHaveLength(2);

    // The app retries a commit whose answer it lost: not asked for again.
    expect((await commit(user, site.id, site.publishId)).body.alreadyCommitted).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(await shotsOf(site.slug)).toHaveLength(0);
  });

  it("gives each version its own picture", async () => {
    const user = await server.signIn();
    const site = await publishOne(user, "Versions");
    await preview(site.id, site.publishId);
    const { publishId } = await startPublish(user, site.id);
    await prepare(user, site.id, publishId, "<h1>Second</h1>");
    await commit(user, site.id, publishId);
    await preview(site.id, publishId);
    const { objects } = await server.env.SITES.list({ prefix: `sites/${site.id}/p/` });
    expect(objects).toHaveLength(2);
  });
});
