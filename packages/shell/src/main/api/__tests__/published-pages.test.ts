import "./e2e-env"; // must stay the first import — see e2e-env.ts
import fs, { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import git from "isomorphic-git";
import { ok } from "neverthrow";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { getWorkspacePath, getWorkspaceSourcePath } from "@/main/api/init";
import { pages } from "@/main/api/models/page.model";
import { workspaces, type Workspace } from "@/main/api/models/workspace.model";
import { listFrames, listFramesByPage, placeFrames } from "@/main/api/services/frames.service";
import { createPage, deletePage, listPages, moveFramesToPage, movePage } from "@/main/api/services/pages.service";
import { db } from "@/main/db";
import { clearMirror } from "@/main/mcp/canvas-mirror";
import { commitSource, initSource, listSource } from "@/main/services/source";
import type { ForkWorkspaceEvent } from "@/main/services/fork.service";
import { startGitServer } from "@/main/services/__tests__/git-server";
import type { CanvasFile, CanvasFileV1 } from "@/renderer/canvas/canvas-file";

// A workspace's pages through a publish and a fork: what canvas.json says of
// them, and the workspace a fork of it is. The fork's git is real, and so is
// the database. Made up: the build and upload (publish.test.ts has those), the
// server, and npm.

const h = vi.hoisted(() => ({ publishSite: vi.fn(), cloudFetch: vi.fn(), netFetch: vi.fn() }));
vi.mock("electron", () => ({ net: { fetch: h.netFetch } }));
vi.mock("@/main/services/publish", () => ({ publishSite: h.publishSite }));
vi.mock("@/main/services/account.service", async (original) => ({ ...(await original<object>()), cloudFetch: h.cloudFetch }));
vi.mock("@/main/lib/package-manager", async (original) => ({
  ...(await original<object>()),
  async *npmInstall() {
    yield { type: "exit", code: 0 };
  },
}));
const { publishWorkspace } = await import("@/main/services/publish.service");
const { forkPublishedSite } = await import("@/main/services/fork.service");

const MIGRATIONS = fileURLToPath(new URL("../../db/drizzle", import.meta.url));
beforeAll(() => migrate(db, { migrationsFolder: MIGRATIONS }));
beforeEach(() => clearMirror());
const closing: (() => void)[] = [];
afterEach(() => closing.splice(0).forEach((close) => close()));

const newWorkspace = async (...components: string[]) => {
  const id = crypto.randomUUID();
  await db.insert(workspaces).values({ id, name: "Shop" });
  const dir = path.join(getWorkspaceSourcePath(id), "src/components/user-components");
  mkdirSync(dir, { recursive: true });
  for (const name of components) writeFileSync(path.join(dir, `${name}.tsx`), `export default () => "${name}"`);
  return id;
};
const at = (componentName: string, x: number, more = {}) => ({ componentName, x, y: 5, width: 100, height: 80, ...more });

/** The canvas.json a publish puts on the site. */
const publish = async (ws: string): Promise<CanvasFile> => {
  h.publishSite.mockResolvedValueOnce(ok({ url: "https://site.test" }));
  (await publishWorkspace(ws))._unsafeUnwrap();
  return JSON.parse(JSON.stringify(h.publishSite.mock.lastCall![0].canvas));
};

/** A fork of a site with the workspace's source and this canvas.json: its last word. */
const fork = async (ws: string, canvas: unknown) => {
  const root = path.join(getWorkspacePath(ws), "site");
  const gitDir = path.join(root, "site.git");
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  await initSource(gitDir);
  const sourceDir = getWorkspaceSourcePath(ws);
  const { head } = await commitSource({ sourceDir, gitDir, files: await listSource(sourceDir), parent: null, message: "Publish", now: 0 });
  await git.writeRef({ fs, gitdir: gitDir, ref: "refs/heads/main", value: head!, force: true });
  const { url, server } = await startGitServer(root, `Basic ${Buffer.from("x:secret").toString("base64")}`);
  closing.push(() => server.close());
  h.cloudFetch.mockResolvedValue(
    ok(
      Response.json({
        remote: `${url}/site.git`,
        token: "secret?expires=1700000000",
        commit: head,
        depth: 1,
        title: "Shop",
        version: 3,
        filesUrl: "https://shop.sites.test",
      }),
    ),
  );
  h.netFetch.mockImplementation(async (input: string, { credentials: _c, ...init }: RequestInit) =>
    input === "https://shop.sites.test/canvas.json" ? Response.json(canvas) : fetch(input, init),
  );
  let last: ForkWorkspaceEvent | undefined;
  for await (const event of forkPublishedSite("site-1")) last = event;
  return last!;
};
const forked = async (ws: string, canvas: unknown): Promise<Workspace> => {
  const last = await fork(ws, canvas);
  if (last.type !== "done") throw new Error(JSON.stringify(last));
  return last.workspace;
};

/** Its pages in order, each with its frames and where they are. */
const canvasOf = async (ws: string) =>
  (await listFramesByPage(ws))
    ._unsafeUnwrap()
    .map((page) => [page.name, Object.fromEntries(page.frames.map(({ name, layout }) => [name, layout]))] as const);

const shop = async () => {
  const ws = await newWorkspace("Cart", "Hero", "New", "Pay");
  const landing = (await listPages(ws))._unsafeUnwrap()[0]!.id;
  const checkout = (await createPage(ws, "Checkout"))._unsafeUnwrap().id;
  const ideas = (await createPage(ws, "Ideas"))._unsafeUnwrap().id;
  await listFrames(ws);
  await placeFrames(ws, [
    at("Hero", 1),
    at("Cart", 2, { sized: true, autoHeight: true }),
    at("Pay", 300, { sized: true }),
    at("Gone", 900),
  ]);
  // New isn't anywhere on its page yet: the window hasn't shown it.
  await moveFramesToPage(ws, checkout, ["Cart", "New", "Pay"]);
  await movePage(ws, checkout, landing);
  return { ws, landing, checkout, ideas };
};

test("a publish has every page, in order and empty or not, each with its own frames", async () => {
  const { ws, landing, checkout, ideas } = await shop();
  const canvas = await publish(ws);
  expect(canvas).toEqual({
    version: 2,
    name: "Shop",
    pages: [
      {
        id: checkout,
        name: "Checkout",
        components: [{ name: "Cart" }, { name: "New" }, { name: "Pay" }],
        layouts: [at("Cart", 2, { sized: true, autoHeight: true }), at("Pay", 300, { sized: true })],
      },
      { id: landing, name: "Page 1", components: [{ name: "Hero" }], layouts: [at("Hero", 1)] },
      { id: ideas, name: "Ideas", components: [], layouts: [] },
    ],
  });
  // Published again, a page has the id its links have.
  expect((await publish(ws)).pages.map((page) => page.id)).toEqual([checkout, landing, ideas]);
});

test("a fork has the site's pages, its own from then on", async () => {
  const { ws } = await shop();
  const before = await canvasOf(ws);
  const copy = await forked(ws, await publish(ws));
  expect(copy).toMatchObject({ name: "Shop (fork)", forkedFromSiteId: "site-1", forkedFromVersion: 3 });
  expect(await canvasOf(copy.id)).toEqual(before);
  expect(before.map(([name]) => name)).toEqual(["Checkout", "Page 1", "Ideas"]);

  const ids = async (id: string) => (await listPages(id))._unsafeUnwrap().map((page) => page.id);
  expect(new Set([...(await ids(ws)), ...(await ids(copy.id))]).size).toBe(6);
  // Its first page is the oldest, and one added goes last.
  const rows = await db.select().from(pages).where(eq(pages.workspaceId, copy.id)).orderBy(pages.createdAt);
  expect(rows.map((page) => [page.name, page.position])).toEqual([["Checkout", 0], ["Page 1", 1], ["Ideas", 2]]);
  await createPage(copy.id, "Mine");
  await moveFramesToPage(copy.id, (await ids(copy.id))[2]!, ["Hero"]);
  expect((await canvasOf(copy.id)).map(([name, frames]) => [name, Object.keys(frames)])).toEqual([
    ["Checkout", ["Cart", "New", "Pay"]],
    ["Page 1", []],
    ["Ideas", ["Hero"]],
    ["Mine", []],
  ]);
  expect(await canvasOf(ws)).toEqual(before);
});

test("a fork of a fork, and so on, is the same", async () => {
  const { ws } = await shop();
  const copy = await forked(ws, await publish(ws));
  const again = await forked(copy.id, await publish(copy.id));
  expect(await canvasOf(again.id)).toEqual(await canvasOf(ws));
});

test("a fork of a site from before there were pages has one, with everything on it", async () => {
  const ws = await newWorkspace("Cart", "Hero");
  const old: CanvasFileV1 = {
    version: 1,
    name: "Shop",
    components: [{ name: "Cart" }, { name: "Hero" }],
    layouts: [at("Hero", 7)],
  };
  const copy = await forked(ws, old);
  expect(await canvasOf(copy.id)).toEqual([["Page 1", { Cart: null, Hero: { ...at("Hero", 7), sized: false, autoHeight: false } }]]);
});

test("it's a fork whatever the site's canvas.json is", async () => {
  const ws = await newWorkspace("Cart", "Hero");
  const page = (name: string, ...names: string[]) => ({
    id: "same",
    name,
    components: names.map((name) => ({ name })),
    layouts: names.map((name, i) => at(name, i)),
  });
  const pagesOf = async (canvas: unknown) =>
    (await canvasOf((await forked(ws, canvas)).id)).map(([name, frames]) => `${name}: ${Object.keys(frames)}`);
  expect({
    unreadable: await pagesOf({ version: 2, pages: [{ name: "No id" }] }),
    noPages: await pagesOf({ version: 2, pages: [] }),
    notOne: await pagesOf("nope"),
    // A frame on two pages is on the first, and one page's id on two is two pages.
    twice: await pagesOf({ version: 2, pages: [page("A", "Cart", "Cart"), page("B", "Cart", "Hero")] }),
    // A frame the file has and the source doesn't isn't there, and the other way round it's on the page that opens.
    others: await pagesOf({ version: 2, pages: [page("A", "Ghost"), page("B", "Hero")] }),
    empty: await pagesOf({ version: 2, pages: [page("A"), page("B")] }),
  }).toEqual({
    unreadable: ["Page 1: Cart,Hero"],
    noPages: ["Page 1: Cart,Hero"],
    notOne: ["Page 1: Cart,Hero"],
    twice: ["A: Cart", "B: Hero"],
    others: ["A: Cart", "B: Hero"],
    empty: ["A: Cart,Hero", "B: "],
  });
});

test("a fork whose pages can't be saved leaves no workspace", async () => {
  const { ws } = await shop();
  const canvas = await publish(ws);
  const count = async () => (await db.select().from(workspaces)).length;
  const before = await count();
  await db.run("CREATE TRIGGER full BEFORE INSERT ON frame_layouts BEGIN SELECT RAISE(ABORT, 'disk is full'); END");
  try {
    expect(await fork(ws, canvas)).toMatchObject({ type: "error", error: { code: "FORK_FAILED" } });
  } finally {
    await db.run("DROP TRIGGER full");
  }
  expect(await count()).toBe(before);
  const known = new Set((await db.select({ id: workspaces.id }).from(workspaces)).map((w) => w.id));
  const root = path.dirname(getWorkspacePath(ws));
  expect(fs.readdirSync(root).filter((id) => !known.has(id))).toEqual([]);
});

test("every frame read is on a page that's in the list, though its page goes as it's read", async () => {
  const ws = await newWorkspace("Card");
  const one = (await listPages(ws))._unsafeUnwrap()[0]!.id;
  const two = (await createPage(ws))._unsafeUnwrap().id;
  await moveFramesToPage(ws, two, ["Card"]);
  const [read, , gone] = await Promise.all([
    listFramesByPage(ws),
    moveFramesToPage(ws, one, ["Card"]),
    deletePage(ws, two),
  ]);
  expect(gone.isOk()).toBe(true);
  expect(read._unsafeUnwrap().flatMap((page) => page.frames.map((f) => f.name))).toEqual(["Card"]);
});
