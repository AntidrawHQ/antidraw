import "./e2e-env"; // must stay the first import — see e2e-env.ts
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/libsql/migrator";
import type { WebContents } from "electron";
import { ok } from "neverthrow";
import { beforeAll, expect, test, vi } from "vitest";
import { app } from "@/main/api";
import { workspaces } from "@/main/api/models/workspace.model";
import { getFrameLayouts } from "@/main/api/services/frame-layout.service";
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
const at = (componentName: string, x: number) => ({ componentName, x, y: 0, width: 100, height: 100 });
const place = (ws: string, ...layouts: object[]) =>
  app.request(
    `/api/workspaces/${ws}/frame-layouts`,
    withAppKey({ method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ layouts }) }),
  );
const places = async (ws: string) =>
  Object.fromEntries((await getFrameLayouts(ws))._unsafeUnwrap().map(({ workspaceId: _, componentName, ...l }) => [componentName, l]));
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
  const mainWindow = {} as WebContents;
  // The window goes as soon as it's answered: so does this.
  const close = (sender: WebContents, ...args: unknown[]) =>
    new Promise((resolve) => {
      const event = { sender, set returnValue(answer: unknown) { resolve(answer); } };
      void placeFramesAtClose(event, mainWindow, args[0], args[1]);
    });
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
  const dir = path.join(process.env.ANTIDRAW_ROOT!, "workspaces", ws, "source/src/components/user-components");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "Card.tsx"), "");
  await place(ws, at("Card", 1), at("Gone", 1));
  publishSite.mockResolvedValue(ok({ url: "https://site.test" }));
  await publishWorkspace(ws);
  expect(publishSite.mock.calls[0]![0].canvas.layouts).toEqual([at("Card", 1)]);
});
