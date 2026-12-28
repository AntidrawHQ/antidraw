import "./e2e-env"; // must stay the first import — see e2e-env.ts
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import fc from "fast-check";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { app } from "@/main/api";
import { framePages, pages } from "@/main/api/models/page.model";
import { workspaces } from "@/main/api/models/workspace.model";
import { setTrashItemForTests } from "@/main/api/services/component.service";
import { getFrameLayouts } from "@/main/api/services/frame-layout.service";
import { describePages, listFrames, type Frame } from "@/main/api/services/frames.service";
import { listPages, type Page } from "@/main/api/services/pages.service";
import { db } from "@/main/db";
import { appEvents } from "@/main/lib/app-events";
import { clearMirror, setMirror } from "@/main/mcp/canvas-mirror";
import { moveToPage, pageTools } from "@/main/api/tools/pages";
import type { AppEvent } from "@/shared/app-events";
import { connectWindow } from "./window-connection";
import { withAppKey } from "./with-app-key";

connectWindow();
const { watchAppEvents } = await import("@/renderer/lib/api");
const { onAppEvent } = await import("@/renderer/lib/app-events");
const { queryKeys } = await import("@/renderer/lib/query-keys");

const MIGRATIONS = fileURLToPath(new URL("../../db/drizzle", import.meta.url));
beforeAll(async () => {
  await migrate(db, { migrationsFolder: MIGRATIONS });
  setTrashItemForTests(async (file) => rmSync(file));
});

const news: AppEvent[] = [];
appEvents.on("event", (event) => news.push(event));
beforeEach(() => {
  news.length = 0;
  clearMirror();
});
// The window opens a page.
const open = (picked: Record<string, string>) =>
  expect(setMirror({ activeWorkspaceId: null, pickedPages: picked, selection: null, tags: [] })).toBe(true);


const newWorkspace = async () => {
  const id = crypto.randomUUID();
  await db.insert(workspaces).values({ id, name: "w" });
  return id;
};
const send = async (method: string, url: string, body?: object) => {
  const res = await app.request(
    `/api/workspaces/${url}`,
    withAppKey({ method, headers: { "Content-Type": "application/json" }, ...(body && { body: JSON.stringify(body) }) }),
  );
  const answer = (await res.json()) as { error?: { code: string } };
  return res.ok ? answer : (answer.error?.code ?? res.status);
};
const size = { y: 0, width: 100, height: 100 };
const write = (ws: string, name: string) => {
  const dir = path.join(process.env.ANTIDRAW_ROOT!, "workspaces", ws, "source/src/components/user-components");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${name}.tsx`), "");
};
const create = (ws: string, at: Record<string, number>, page?: string) =>
  send("POST", `${ws}/frames`, {
    frames: Object.entries(at).map(([name, x]) => ({ name, source: "", layout: { ...size, x } })),
    page,
  });
// A frame from before there were pages: placed, and on none by name.
const fromBefore = async (ws: string, name: string) => {
  await send("PATCH", `${ws}/frames`, { layouts: [{ ...size, componentName: name, x: 3 }] });
  write(ws, name);
};
const add = (ws: string, name?: string) => send("POST", `${ws}/pages`, { name }) as Promise<Page>;
const remove = (ws: string, page: string) => send("DELETE", `${ws}/pages/${page}`);
const trash = (ws: string, ...names: string[]) => send("POST", `${ws}/frames/delete`, { names });
const moveTo = (ws: string, page: string, ...names: string[]) => send("POST", `${ws}/pages/${page}/frames`, { names });
const order = (ws: string, page: string, before: string | null) => send("POST", `${ws}/pages/${page}/move`, { before });
const pageList = async (ws: string) => (await send("GET", `${ws}/pages`)) as Page[];
// Each frame as "page: x".
const frames = async (ws: string) => {
  const names = new Map((await pageList(ws)).map((p) => [p.id, p.name]));
  const list = (await send("GET", `${ws}/frames`)) as Frame[];
  return Object.fromEntries(list.map((f) => [f.name, `${names.get(f.page)}: ${f.layout?.x}`]));
};

test("a workspace has a Page 1 from the start, with every frame on it, and the same one each time", async () => {
  const ws = await newWorkspace();
  write(ws, "Agents");
  await create(ws, { Card: 1 });
  const lists = await Promise.all([pageList(ws), pageList(ws), pageList(ws)]);
  expect(lists[0]!.map((p) => p.name)).toEqual(["Page 1"]);
  expect(new Set(lists.map((l) => l[0]!.id)).size).toBe(1);
  expect(await frames(ws)).toEqual({ Agents: "Page 1: undefined", Card: "Page 1: 1" });
  expect(news).toEqual([]);
});

test("pages are made, named and put in order", async () => {
  const ws = await newWorkspace();
  const [one] = await pageList(ws);
  const two = await add(ws);
  const landing = await add(ws, "  Landing ");
  await send("PATCH", `${ws}/pages/${two.id}`, { name: "Page 4" });
  // The next number that's free.
  const five = await add(ws);
  expect((await pageList(ws)).map((p) => p.name)).toEqual(["Page 1", "Page 4", "Landing", "Page 5"]);

  await order(ws, landing.id, one!.id);
  await order(ws, two.id, null);
  await order(ws, landing.id, landing.id);
  expect((await pageList(ws)).map((p) => p.name)).toEqual(["Landing", "Page 1", "Page 5", "Page 4"]);
  await remove(ws, five.id);
  await add(ws, "Last");
  expect((await pageList(ws)).map((p) => p.name)).toEqual(["Landing", "Page 1", "Page 4", "Last"]);
  // First in the list or not, Page 1 is the oldest.
  await fromBefore(ws, "Old");
  expect(await frames(ws)).toEqual({ Old: "Page 1: 3" });
  expect(new Set(news.map((e) => JSON.stringify(e)))).toEqual(
    new Set([JSON.stringify({ type: "pages.changed", workspaceId: ws })]),
  );
});

test("the first page made is the oldest, whatever the clock says", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    for (const later of [0, -60_000]) {
      const ws = await newWorkspace();
      vi.setSystemTime(1_800_000_000_000);
      // Page 1 is made as this one is asked for.
      const two = await add(ws);
      vi.setSystemTime(1_800_000_000_000 + later);
      const more = [two, await add(ws), await add(ws)];
      for (const page of more) await order(ws, page.id, (await pageList(ws))[0]!.id);
      await fromBefore(ws, "Old");
      expect(await frames(ws)).toEqual({ Old: "Page 1: 3" });
    }
  } finally {
    vi.useRealTimers();
  }
});

test("what's gone, another workspace's, or not a name is refused", async () => {
  const [ws, other] = [await newWorkspace(), await newWorkspace()];
  const [mine] = await pageList(ws);
  const [theirs] = await pageList(other);
  write(ws, "Card");
  const refused = [
    ...[theirs!.id, crypto.randomUUID()].flatMap((page) => [
      send("PATCH", `${ws}/pages/${page}`, { name: "x" }),
      remove(ws, page),
      order(ws, page, null),
      order(ws, mine!.id, page),
      moveTo(ws, page, "Card"),
      create(ws, { New: 1 }, page),
    ]),
  ];
  expect(new Set(await Promise.all(refused))).toEqual(new Set(["PAGE_NOT_FOUND"]));
  expect(await moveTo(ws, (await add(ws)).id, "Card", "Gone")).toBe("FRAME_NOT_FOUND");
  expect(await add(ws, " ")).toBe(400);
  expect(await remove(ws, "4")).toBe(400);
  expect(await send("GET", `${crypto.randomUUID()}/pages`)).toBe("NOT_FOUND");
  expect(await frames(ws)).toEqual({ Card: "Page 1: undefined" });
  expect((await pageList(other)).map((p) => p.name)).toEqual(["Page 1"]);
});

test("only an empty page is deleted, and never the last", async () => {
  const ws = await newWorkspace();
  const [one] = await pageList(ws);
  expect(await remove(ws, one!.id)).toBe("LAST_PAGE");
  const two = await add(ws);
  await create(ws, { Card: 1 }, two.id);
  // One an agent wrote, which main hasn't put on a page yet.
  write(ws, "Agents");
  expect([await remove(ws, one!.id), await remove(ws, two.id)]).toEqual(["PAGE_NOT_EMPTY", "PAGE_NOT_EMPTY"]);

  await moveTo(ws, two.id, "Agents");
  expect(await remove(ws, one!.id)).toEqual({ ok: true });
  expect(await frames(ws)).toEqual({ Agents: "Page 2: undefined", Card: "Page 2: 1" });
});

test("a deleted frame comes back on its page where it was, or unplaced once the page is gone", async () => {
  const ws = await newWorkspace();
  const two = await add(ws);
  const layout = { ...size, componentName: "Card", x: 5 };
  expect(await create(ws, { Card: 5 }, two.id)).toEqual({ created: [{ name: "Card", page: two.id, layout }] });
  await create(ws, { Menu: 6 }, two.id);
  await create(ws, { Home: 7 });
  await trash(ws, "Card", "Menu");
  write(ws, "Card");
  expect(await frames(ws)).toEqual({ Card: "Page 2: 5", Home: "Page 1: 7" });

  await trash(ws, "Card");
  await remove(ws, two.id);
  write(ws, "Card");
  expect(await frames(ws)).toEqual({ Card: "Page 1: undefined", Home: "Page 1: 7" });
});

test("moved frames keep their places, or go right of the rest together when one would cover a frame", async () => {
  const ws = await newWorkspace();
  const two = await add(ws);
  await create(ws, { A: 0, F: 200, B: 150, Gone: 5000 });
  await create(ws, { C: 100, D: 400 }, two.id);
  await trash(ws, "Gone");
  news.length = 0;

  await moveTo(ws, two.id, "A", "F");
  // Touching isn't covering.
  expect(await frames(ws)).toEqual({
    A: "Page 2: 0", B: "Page 1: 150", C: "Page 2: 100", D: "Page 2: 400", F: "Page 2: 200",
  });
  const [one] = await pageList(ws);
  await create(ws, { E: 1000 }, two.id);
  await moveTo(ws, one!.id, "C", "D", "E");
  expect(await frames(ws)).toEqual({
    A: "Page 2: 0", B: "Page 1: 150", C: "Page 1: 350", D: "Page 1: 650", E: "Page 1: 1250", F: "Page 2: 200",
  });
  expect(news).toEqual([{ type: "frames.changed", workspaceId: ws }, { type: "frames.changed", workspaceId: ws }]);
  // There already.
  await moveTo(ws, one!.id, "B", "C");
  expect(news).toHaveLength(2);
});

test("deleting a workspace takes its pages", async () => {
  const ws = await newWorkspace();
  await create(ws, { Card: 1 }, (await add(ws)).id);
  await send("DELETE", ws);
  const left = [...(await db.select().from(pages)), ...(await db.select().from(framePages))];
  expect(left.filter((row) => row.workspaceId === ws)).toEqual([]);
});

test("the window's pages follow main's, whoever changes them", async () => {
  const ws = await newWorkspace();
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const list = new QueryObserver(queryClient, {
    queryKey: queryKeys.pages.byWorkspace(ws),
    queryFn: async () => (await listPages(ws))._unsafeUnwrap(),
  });
  const stop = [list.subscribe(() => {}), watchAppEvents((event) => onAppEvent(queryClient, event))];
  const shows = (...names: string[]) =>
    vi.waitFor(() => expect(list.getCurrentResult().data?.map((p) => p.name)).toEqual(names), { timeout: 3000 });
  await shows("Page 1");
  await vi.waitFor(() => expect(appEvents.listenerCount("event")).toBe(2));
  const two = await add(ws);
  await shows("Page 1", "Page 2");
  await remove(ws, two.id);
  await shows("Page 1");
  stop.forEach((f) => f());
});

test("a new frame goes on the page the window has open, and stays there", async () => {
  const [ws, other] = [await newWorkspace(), await newWorkspace()];
  const [two, three] = [await add(ws), await add(ws)];
  await fromBefore(ws, "Old");
  open({ [ws]: two.id, [other]: three.id });
  write(ws, "Agents");
  expect(await frames(ws)).toEqual({ Agents: "Page 2: undefined", Old: "Page 1: 3" });
  // Another page is opened, and the file written again.
  open({ [ws]: three.id });
  await trash(ws, "Agents");
  expect(await frames(ws)).toEqual({ Old: "Page 1: 3" });
  write(ws, "Agents");
  write(ws, "More");
  expect(await frames(ws)).toEqual({ Agents: "Page 2: undefined", More: "Page 3: undefined", Old: "Page 1: 3" });

  // The page that was open is gone, or none was picked: the first is open.
  await moveTo(ws, two.id, "More");
  await remove(ws, three.id);
  await order(ws, two.id, (await pageList(ws))[0]!.id);
  write(ws, "Last");
  clearMirror();
  expect(await frames(ws)).toMatchObject({ Last: "Page 2: undefined" });
  write(ws, "Unpicked");
  expect(await frames(ws)).toMatchObject({ Unpicked: "Page 2: undefined" });
});

test("agents are told the pages as the window has them open, with what's on each", async () => {
  const ws = await newWorkspace();
  const [one] = await pageList(ws);
  const two = await add(ws);
  await create(ws, { Card: 1 });
  open({ [ws]: two.id });
  write(ws, "Agents");
  expect((await describePages(ws))._unsafeUnwrap()).toEqual([
    { id: one!.id, name: "Page 1", open: false, components: ["Card"] },
    { id: two.id, name: "Page 2", open: true, components: ["Agents"] },
  ]);
});

test("an agent names a new page's components before it writes them, and they're there from the start", async () => {
  const ws = await newWorkspace();
  const [one] = await pageList(ws);
  const two = await add(ws, "Checkout");
  await create(ws, { Card: 1 });
  open({ [ws]: one!.id });
  news.length = 0;
  expect((await moveToPage(ws, two.id, ["Cart", "Cart", "Pay"]))._unsafeUnwrap()).toMatchObject({
    page: two.id,
    notWrittenYet: ["Cart", "Cart", "Pay"],
  });
  // Nothing on the canvas is different yet.
  expect(news).toEqual([]);
  write(ws, "Cart");
  write(ws, "Pay");
  expect(await frames(ws)).toEqual({ Card: "Page 1: 1", Cart: "Checkout: undefined", Pay: "Checkout: undefined" });
  // One just written, moved before anything has read it, to the oldest page.
  open({ [ws]: two.id });
  write(ws, "Quick");
  await moveToPage(ws, one!.id, ["Quick"]);
  expect(await frames(ws)).toMatchObject({ Quick: "Page 1: undefined" });
  await moveToPage(ws, two.id, ["Card"]);
  expect(news).toEqual([{ type: "frames.changed", workspaceId: ws }]);
  expect((await moveToPage(ws, crypto.randomUUID(), ["Card"]))._unsafeUnwrapErr().code).toBe("PAGE_NOT_FOUND");
});

test("the chat's tools make, name and fill a page of its workspace, and the window hears of it", async () => {
  const ws = await newWorkspace();
  const [one] = await pageList(ws);
  await create(ws, { Card: 1 });
  news.length = 0;
  const call = async (name: string, args: object = {}) => {
    const tool = pageTools(ws).find((t) => t.name === name)! as unknown as {
      handler: (args: object, extra: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>;
    };
    const { content, isError } = await tool.handler(args, {});
    return isError ? { error: content[0]!.text } : JSON.parse(content[0]!.text);
  };
  const { id } = await call("create_page");
  expect(await call("rename_page", { page: id, name: "Checkout" })).toEqual({ id, name: "Checkout" });
  expect(await call("move_to_page", { page: id, components: ["Card", "Pay"] })).toEqual({
    page: id,
    components: ["Card", "Pay"],
    notWrittenYet: ["Pay"],
  });
  expect(await call("list_pages")).toEqual([
    { id: one!.id, name: "Page 1", open: true, components: [] },
    { id, name: "Checkout", open: false, components: ["Card"] },
  ]);
  expect(news.map((e) => e.type)).toEqual(["pages.changed", "pages.changed", "frames.changed"]);
  expect(await call("rename_page", { page: crypto.randomUUID(), name: "x" })).toEqual({ error: "That page isn't there any more" });
});

// Against a model: a frame's page is settled as it appears, or as an agent
// names it, and from then only a move, or its page's deletion, changes it.
test("a new frame lands on the open page, and only a move takes it off", async () => {
  const name = fc.constantFrom("A", "B", "C", "D");
  const nth = fc.nat(4);
  const command = fc.oneof(
    fc.record({ do: fc.constant("add" as const) }),
    fc.record({ do: fc.constant("remove" as const), nth }),
    fc.record({ do: fc.constant("order" as const), nth, before: nth }),
    fc.record({ do: fc.constant("open" as const), nth }),
    fc.record({ do: fc.constant("move" as const), nth, names: fc.uniqueArray(name, { minLength: 1 }) }),
    fc.record({ do: fc.constant("write" as const), name }),
    fc.record({ do: fc.constant("trash" as const), name }),
  );
  await fc.assert(
    fc.asyncProperty(fc.array(command, { maxLength: 14 }), async (commands) => {
      const ws = await newWorkspace();
      clearMirror();
      let list = (await pageList(ws)).map((p) => p.id);
      let picked: string | undefined;
      const on = new Map<string, string>();
      const files = new Set<string>();
      const isOpen = () => (picked && list.includes(picked) ? picked : list[0]!);
      for (const c of commands) {
        const id = "nth" in c ? list[c.nth % list.length]! : "";
        if (c.do === "add") list = [...list, (await add(ws)).id];
        if (c.do === "remove") {
          const kept = list.length === 1 || [...files].some((f) => on.get(f) === id);
          expect(await remove(ws, id)).toEqual(kept ? expect.any(String) : { ok: true });
          if (!kept) {
            list = list.filter((p) => p !== id);
            for (const [f, page] of on) if (page === id) on.delete(f);
          }
        }
        if (c.do === "order") {
          const before = list[c.before % list.length]!;
          await order(ws, id, before);
          if (before !== id) list = list.filter((p) => p !== id).flatMap((p) => (p === before ? [id, p] : [p]));
        }
        if (c.do === "open") open({ [ws]: (picked = id) });
        if (c.do === "move") {
          await moveToPage(ws, id, c.names);
          for (const f of c.names) on.set(f, id);
        }
        if (c.do === "write") {
          write(ws, c.name);
          files.add(c.name);
          if (!on.has(c.name)) on.set(c.name, isOpen());
        }
        if (c.do === "trash") {
          await trash(ws, c.name);
          files.delete(c.name);
        }
        const got = Object.fromEntries((await listFrames(ws))._unsafeUnwrap().map((f) => [f.name, f.page]));
        expect(got).toEqual(Object.fromEntries([...files].map((f) => [f, on.get(f)])));
      }
    }),
    { numRuns: Number(process.env.RUNS ?? 100) },
  );
});

// Whatever is asked for, all at once, in any order: every frame is on one
// page that's there, and none covers another.
test("any commands at once leave every frame on a page, and none on top of another", async () => {
  const name = fc.constantFrom("A", "B", "C", "D");
  const nth = fc.nat(4);
  const command = fc.oneof(
    fc.record({ do: fc.constant("add" as const) }),
    fc.record({ do: fc.constant("remove" as const), nth }),
    fc.record({ do: fc.constant("order" as const), nth, before: fc.option(nth) }),
    fc.record({ do: fc.constant("move" as const), nth, names: fc.uniqueArray(name, { minLength: 1 }) }),
    fc.record({ do: fc.constant("trash" as const), name }),
    fc.record({ do: fc.constant("write" as const), name: fc.constantFrom("E", "F") }),
    fc.record({ do: fc.constant("create" as const), name, nth: fc.option(nth, { nil: undefined }) }),
  );
  await fc.assert(
    fc.asyncProperty(fc.array(fc.array(command, { minLength: 1, maxLength: 4 }), { maxLength: 6 }), async (rounds) => {
      const ws = await newWorkspace();
      await create(ws, { A: 0, B: 200, C: 400 });
      // New ones left of them all: a move only ever goes right.
      let next = 0;
      for (const round of rounds) {
        const ids = (await pageList(ws)).map((p) => p.id);
        const id = (n: number) => ids[n % ids.length]!;
        const answers = await Promise.all(
          round.map((c) => {
            if (c.do === "add") return add(ws);
            if (c.do === "remove") return remove(ws, id(c.nth));
            if (c.do === "order") return order(ws, id(c.nth), c.before === null ? null : id(c.before));
            if (c.do === "move") return moveTo(ws, id(c.nth), ...c.names);
            if (c.do === "trash") return trash(ws, c.name);
            if (c.do === "write") return write(ws, c.name);
            return create(ws, { [c.name]: (next -= 200) }, c.nth === undefined ? undefined : id(c.nth));
          }),
        );
        expect(answers.filter((a) => typeof a === "number" || a === "DB_ERROR" || a === "FS_ERROR")).toEqual([]);

        const there = await pageList(ws);
        const list = (await listFrames(ws))._unsafeUnwrap();
        expect(there.length).toBeGreaterThan(0);
        expect(new Set(there.map((p) => p.name)).size).toBe(there.length);
        for (const f of list) expect(there.map((p) => p.id)).toContain(f.page);
        for (const a of list) {
          for (const b of list) {
            if (a !== b && a.page === b.page && a.layout && b.layout) expect(Math.abs(a.layout!.x - b.layout!.x)).toBeGreaterThanOrEqual(100);
          }
        }
      }
    }),
    { numRuns: Number(process.env.RUNS ?? 100) },
  );
});

test("a database from before there were pages upgrades with every frame where it was", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "pages-upgrade-"));
  const before = path.join(root, "drizzle");
  cpSync(MIGRATIONS, before, { recursive: true });
  const journalPath = path.join(before, "meta/_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf-8")) as { entries: { tag: string }[] };
  journal.entries = journal.entries.slice(0, journal.entries.findIndex((e) => e.tag === "0012_add_pages"));
  writeFileSync(journalPath, JSON.stringify(journal));

  const old = drizzle(createClient({ url: `file:${path.join(root, "old.db")}` }));
  await migrate(old, { migrationsFolder: before });
  await old.run("insert into workspaces (id, name) values ('w', 'w')");
  await old.run("insert into frame_layouts (workspace_id, component_name, x, y, width, height, sized) values ('w', 'Card', 1.5, -2, 3, 4, 1)");
  const rows = async () => (await old.run("select * from frame_layouts")).rows.map((r) => ({ ...r }));
  const was = await rows();
  await migrate(old, { migrationsFolder: MIGRATIONS });
  expect(await rows()).toEqual(was);
  expect((await old.run("select * from pages")).rows).toEqual([]);
  rmSync(root, { recursive: true });
});

test("a place given for the page a frame has since left isn't taken", async () => {
  const ws = await newWorkspace();
  const [one] = await pageList(ws);
  const two = await add(ws);
  await create(ws, { Card: 1, Menu: 1000 });
  const place = (at: Record<string, number>, page?: string) =>
    send("PATCH", `${ws}/frames`, {
      layouts: Object.entries(at).map(([componentName, x]) => ({ componentName, ...size, x, ...(page && { page }) })),
    });
  await moveTo(ws, two.id, "Card");
  // The user's drag on Page 1, saved after the agent's move.
  expect(await place({ Card: 5, Menu: 5 }, one!.id)).toEqual({ ok: true });
  expect(await frames(ws)).toEqual({ Card: "Page 2: 1", Menu: "Page 1: 5" });
  await place({ Card: 7 }, two.id);
  // With no page (a fork's places), it's wherever the frame is.
  await place({ Menu: 8 });
  expect(await frames(ws)).toEqual({ Card: "Page 2: 7", Menu: "Page 1: 8" });
  // The window's save as it closes goes the same way (main.ts).
  expect(await place({ Card: 9 }, "nope")).not.toEqual({ ok: true });
});

test("a frame's place is still only its place", async () => {
  const ws = await newWorkspace();
  const two = await add(ws);
  await create(ws, { Card: 1 }, two.id);
  await send("PATCH", `${ws}/frames`, { layouts: [{ ...size, componentName: "Card", x: 9 }] });
  expect(await frames(ws)).toEqual({ Card: "Page 2: 9" });
  expect((await getFrameLayouts(ws))._unsafeUnwrap()).toHaveLength(1);
});
