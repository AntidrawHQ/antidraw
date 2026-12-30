import "./e2e-env"; // must stay the first import — see e2e-env.ts
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/libsql/migrator";
import type { WebContents } from "electron";
import { ok } from "neverthrow";
import { beforeAll, expect, test, vi } from "vitest";
import { app } from "@/main/api";
import { workspaces } from "@/main/api/models/workspace.model";
import { setTrashItemForTests } from "@/main/api/services/component.service";
import { getFrameLayouts } from "@/main/api/services/frame-layout.service";
import { listFrames } from "@/main/api/services/frames.service";
import { db } from "@/main/db";
import { placeFramesAtClose } from "@/main/lib/place-frames-at-close";
import { withAppKey } from "./with-app-key";

const publishSite = vi.hoisted(() => vi.fn());
vi.mock("electron", () => ({ net: { fetch: () => {} } }));
vi.mock("@/main/services/publish", () => ({ publishSite }));
vi.mock("@/main/services/account.service", async (original) => ({ ...(await original<object>()), cloudFetch: vi.fn() }));

const MIGRATIONS = fileURLToPath(new URL("../../db/drizzle", import.meta.url));
beforeAll(() => migrate(db, { migrationsFolder: MIGRATIONS }));

const newWorkspace = async () => {
  const id = crypto.randomUUID();
  await db.insert(workspaces).values({ id, name: "w" });
  return id;
};
const fileOf = (ws: string, name: string) =>
  path.join(process.env.ANTIDRAW_ROOT!, "workspaces", ws, "source/src/components/user-components", `${name}.tsx`);
const write = (ws: string, name: string) => {
  mkdirSync(path.dirname(fileOf(ws, name)), { recursive: true });
  writeFileSync(fileOf(ws, name), "");
};
const at = (componentName: string, x: number) => ({ componentName, x, y: 0, width: 100, height: 100 });
const send = async (method: string, url: string, body: object) =>
  app.request(
    `/api/workspaces/${url}`,
    withAppKey({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  );
const place = (ws: string, ...layouts: object[]) => send("PATCH", `${ws}/frames`, { layouts });
const create = (ws: string, ...names: string[]) =>
  send("POST", `${ws}/frames`, { frames: names.map((name, i) => ({ name, source: "", layout: at(name, i + 1) })) });
const list = async (ws: string) => {
  const res = await app.request(`/api/workspaces/${ws}/frames`, withAppKey({}));
  const frames = (await res.json()) as { name: string; layout: { x: number } | null }[];
  return Object.fromEntries(frames.map((f) => [f.name, f.layout?.x]));
};
const places = async (ws: string) =>
  Object.fromEntries((await getFrameLayouts(ws))._unsafeUnwrap().map(({ componentName, ...l }) => [componentName, l]));
const mainWindow = {} as WebContents;
// The window goes as soon as it's answered: so does this.
const close = (sender: WebContents, ...args: unknown[]) =>
  new Promise((resolve) => {
    const event = { sender, set returnValue(answer: unknown) { resolve(answer); } };
    void placeFramesAtClose(event, mainWindow, args[0], args[1]);
  });
const row = { x: 1, y: 0, width: 100, height: 100, sized: false, autoHeight: false };

test("places the frames given, all of each, and leaves the rest and the other workspaces be", async () => {
  const [ws, other] = [await newWorkspace(), await newWorkspace()];
  await place(other, at("Card", 1));
  await place(ws, { ...at("Card", 1), sized: true, autoHeight: true }, at("Menu", 1));
  expect((await place(ws, { componentName: "Card", x: 2, y: 3, width: 4, height: 5 }, at("New", 1))).status).toBe(200);
  expect(await places(ws)).toEqual({
    Card: { x: 2, y: 3, width: 4, height: 5, sized: false, autoHeight: false },
    Menu: row,
    New: row,
  });
  expect(await places(other)).toEqual({ Card: row });
  expect((await place(ws)).status).toBe(200);
  expect(Object.keys(await places(ws))).toHaveLength(3);
});

test("a workspace that's gone has no frames to place", async () => {
  expect((await place(crypto.randomUUID(), at("Card", 1))).status).toBe(404);
});

test("a window that's closing is answered once its frames are placed, and always, in 2 seconds", async () => {
  const ws = await newWorkspace();
  expect(await close(mainWindow, ws, [at("Card", 1)])).toBeNull();
  expect(await places(ws)).toEqual({ Card: row });

  // Another window's, and what isn't places: answered, not placed.
  expect(await close({} as WebContents, ws, [at("Card", 2)])).toBeNull();
  expect(await close(mainWindow, ws, [{ componentName: "Card" }])).toBeNull();
  expect(await close(mainWindow, undefined, [at("Card", 2)])).toBeNull();
  expect(await places(ws)).toEqual({ Card: row });

  vi.useFakeTimers();
  const select = vi.spyOn(db, "select").mockReturnValue({ from: () => ({ where: () => new Promise(() => {}) }) } as never);
  const answer = close(mainWindow, ws, [at("Card", 2)]);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await answer).toBeNull();
  select.mockRestore();
  vi.useRealTimers();
});

test("a publish leaves out the places kept for frames that are gone", async () => {
  const { publishWorkspace } = await import("@/main/services/publish.service");
  const ws = await newWorkspace();
  write(ws, "Card");
  await place(ws, at("Card", 1), at("Gone", 1));
  publishSite.mockResolvedValue(ok({ url: "https://site.test" }));
  await publishWorkspace(ws);
  expect(publishSite.mock.calls[0]![0].canvas.layouts).toEqual([at("Card", 1)]);
});

test("lists each frame with its place, and one that's not been put anywhere without", async () => {
  const ws = await newWorkspace();
  write(ws, "Agents");
  expect((await create(ws, "Card", "Menu")).status).toBe(200);
  await place(ws, at("Gone", 9));
  expect(await list(ws)).toEqual({ Agents: undefined, Card: 1, Menu: 2 });
});

test("a list whose places can't be read is an error, not frames without any, which the canvas would save over", async () => {
  const ws = await newWorkspace();
  await create(ws, "Card");
  const select = vi.spyOn(db, "select").mockImplementation(() => {
    throw new Error("no");
  });
  const failed = (await listFrames(ws)).isErr();
  select.mockRestore();
  expect(failed).toBe(true);
  expect(await list(ws)).toEqual({ Card: 1 });
});

test("a delete still going to the trash holds up no list, new frame or closing window", async () => {
  let trashed = () => {};
  setTrashItemForTests(() => new Promise((resolve) => (trashed = resolve)));
  const ws = await newWorkspace();
  await create(ws, "Card", "Menu");
  let deleted = false;
  const deleting = send("POST", `${ws}/frames/delete`, { names: ["Card"] }).then(() => (deleted = true));
  await create(ws, "New");
  await close(mainWindow, ws, [at("Menu", 5)]);
  expect(await list(ws)).toMatchObject({ Menu: 5, New: 1 });
  expect(deleted).toBe(false);
  await vi.waitFor(() => {
    trashed();
    expect(deleted).toBe(true);
  });
  await deleting;
});

test("a deleted frame written again is where it was", async () => {
  setTrashItemForTests(async (file) => rmSync(file));
  const ws = await newWorkspace();
  await create(ws, "Card");
  await send("POST", `${ws}/frames/delete`, { names: ["Card"] });
  expect(await list(ws)).toEqual({});
  write(ws, "Card");
  expect(await list(ws)).toEqual({ Card: 1 });
});

test("frames whose places can't be saved aren't made", async () => {
  const gone = crypto.randomUUID(); // No workspace to have places.
  expect((await create(gone, "Card", "Menu")).status).toBe(404);
  expect([existsSync(fileOf(gone, "Card")), existsSync(fileOf(gone, "Menu"))]).toEqual([false, false]);
});

test("no read finds a frame being made without its place", async () => {
  const ws = await newWorkspace();
  for (let i = 0; i < 20; i++) {
    let making = true;
    const made = create(ws, `A${i}`, `B${i}`).then(() => (making = false));
    // One at a time: they queue, and a slow machine would never be through them.
    while (making) expect((await listFrames(ws))._unsafeUnwrap().filter((f) => !f.layout)).toEqual([]);
    await made;
  }
});

test("a move sent before a frame was made doesn't land on it after", async () => {
  const ws = await newWorkspace();
  await Promise.all([place(ws, at("Card", 9)), create(ws, "Card")]);
  expect(await list(ws)).toEqual({ Card: 1 });
});
