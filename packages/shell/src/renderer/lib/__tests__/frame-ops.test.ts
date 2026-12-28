import { QueryClient, QueryObserver } from "@tanstack/react-query";
import fc from "fast-check";
import { err, ok } from "neverthrow";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FrameLayout } from "@/renderer/canvas/Canvas";
import type { Frame, NewFrame } from "@/main/api";

// A workspace's frames, from the canvas to main: main stands in, in memory,
// and answers as late, or as badly, as a test says.

// `before` main has it, and `after`, on the way back.
type Answer = { before?: number; after?: number; fails?: "before" | "after" | "gone" };
const P1 = "p1";
// `pages`: the frames an agent has put on another page than the first.
const main = { files: new Set<string>(), places: new Map<string, FrameLayout>(), pages: new Map<string, string>() };
const pageOf = (name: string) => main.pages.get(name) ?? P1;
let answers: Answer[] = [];
let saves: string[][] = [];
let savingNow = 0;
let mostAtOnce = 0;
const wait = async (ms = 0) => void (ms && (await new Promise((resolve) => setTimeout(resolve, ms))));
const failed = err({ status: 500 as const, code: "DB_ERROR", message: "no" });

vi.mock("../api", () => ({
  placeFrames: async (ws: string, places: (FrameLayout & { page: string })[]) => {
    const { before, after, fails } = answers.shift() ?? {};
    saves.push(places.map((p) => `${ws} ${p.componentName} ${p.x}`));
    mostAtOnce = Math.max(mostAtOnce, ++savingNow);
    await wait(before);
    // "after": it's saved, and the answer is lost.
    if (!fails || fails === "after") for (const { page, ...p } of places) if (page === pageOf(p.componentName)) main.places.set(p.componentName, p);
    await wait(after);
    savingNow--;
    if (fails === "gone") return err({ status: 404 as const, code: "NOT_FOUND", message: "gone" });
    return fails ? failed : ok(true);
  },
  listFrames: async () => {
    const { before, after, fails } = answers.shift() ?? {};
    await wait(before);
    const read = [...main.files].map((name) => ({ name, page: pageOf(name), layout: main.places.get(name) ?? null }));
    await wait(after);
    return fails ? failed : ok(read);
  },
  // All of them or none, and answered: an answer lost is a crash of main's.
  createFrames: async (_ws: string, frames: NewFrame[], page: string) => {
    const { before, after, fails } = answers.shift() ?? {};
    await wait(before);
    const refused = fails || frames.some((f) => main.files.has(f.name));
    if (!refused) {
      for (const { name, layout } of frames) {
        main.files.add(name);
        main.places.set(name, { ...layout, componentName: name });
        main.pages.set(name, page);
      }
    }
    await wait(after);
    return refused ? failed : ok(frames.map(({ name, layout }) => ({ name, page, layout: { ...layout, componentName: name } })));
  },
  deleteFrames: async (_ws: string, names: string[]) => {
    const { before, after, fails } = answers.shift() ?? {};
    await wait(before);
    const gone = fails ? [] : names.filter((name) => main.files.delete(name));
    await wait(after);
    if (fails) return failed;
    return ok({ deleted: gone.map((name) => ({ name, source: "" })), failed: [], missing: names.filter((n) => !gone.includes(n)) });
  },
  moveFramesToPage: async (_ws: string, page: string, names: string[]) => {
    for (const name of names) main.pages.set(name, page);
    return ok({ ok: true });
  },
}));
const toasts = vi.hoisted(() => ({ shown: null as null | { action: { onClick: () => void } } }));
vi.mock("sonner", () => ({
  toast: Object.assign((_text: string, options: typeof toasts.shown) => (toasts.shown = options), {
    dismiss: () => (toasts.shown = null),
  }),
}));
vi.mock("@/renderer/comments/pieces", () => ({ FLOAT: "", floatShadow: {} }));

const { createFrames, deleteFrames, framesQuery, moveFrames, placeFrames, savePlacesNow } = await import("../frame-ops");

let queryClient: QueryClient;
let workspace = 0;
let ws: string;
const start = () => {
  main.files = new Set(["Card", "Menu"]);
  main.places.clear();
  main.pages.clear();
  answers = [];
  saves = [];
  savingNow = mostAtOnce = 0;
  toasts.shown = null;
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: "always" } } });
  ws = `ws-${++workspace}`;
};
beforeEach(() => {
  vi.useFakeTimers();
  start();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const at = (componentName: string, x: number): FrameLayout => ({ componentName, x, y: 0, width: 100, height: 100 });
const place = (...places: FrameLayout[]) => placeFrames(queryClient, ws, P1, places);
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const read = () => queryClient.fetchQuery(framesQuery(ws) as { queryKey: readonly unknown[] }).catch(() => {});
// What the window does at main's news (lib/app-events).
const reload = async () => {
  await queryClient.cancelQueries(framesQuery(ws));
  await queryClient.invalidateQueries({ queryKey: framesQuery(ws).queryKey });
};
const xs = (list: Iterable<FrameLayout>) => Object.fromEntries([...list].map((l) => [l.componentName, l.x]).sort());
const list = (): Frame[] => queryClient.getQueryData(framesQuery(ws).queryKey) ?? [];
const shown = () => xs(list().flatMap((f) => f.layout ?? []));
const saved = () => xs(main.places.values());

it("shows a move at once, and saves a drag once, its frames only, when it pauses", async () => {
  main.places.set("Menu", at("Menu", 7));
  await read();
  for (let x = 1; x <= 20; x++) {
    place(at("Card", x));
    expect(shown()).toEqual({ Card: x, Menu: 7 });
    await pass(16);
  }
  expect(saves).toEqual([]);
  await pass(500);
  expect(saves).toEqual([[`${ws} Card 20`]]);
  expect(saved()).toEqual({ Card: 20, Menu: 7 });
});

it("saves a workspace's moves with another one open", async () => {
  place(at("Card", 1));
  placeFrames(queryClient, `${ws}-b`, P1, [at("Card", 2)]);
  await pass(500);
  expect(saves).toEqual([[`${ws} Card 1`], [`${ws}-b Card 2`]]);
});

it("saves a move made during a save after it, not beside it", async () => {
  answers = [{ before: 2000 }];
  place(at("Card", 1), at("Menu", 1));
  await pass(500);
  place(at("Card", 2));
  await pass(1000);
  expect(saves).toHaveLength(1);
  await pass(1000);
  expect(saves[1]).toEqual([`${ws} Card 2`]);
  expect(saved()).toEqual({ Card: 2, Menu: 1 });
});

it("says so when a save fails, leaves the frames be, and saves them on Try again or the next move", async () => {
  await read();
  answers = [{ fails: "before" }, { fails: "before" }];
  place(at("Card", 1), at("Menu", 1));
  await pass(500);
  expect(toasts.shown).not.toBeNull();
  expect(shown()).toEqual({ Card: 1, Menu: 1 });

  place(at("Card", 2));
  await pass(500);
  expect(saves[1]).toEqual([`${ws} Card 2`, `${ws} Menu 1`]);
  expect(saved()).toEqual({});

  toasts.shown!.action.onClick();
  await pass(0);
  expect(saved()).toEqual({ Card: 2, Menu: 1 });
  expect(toasts.shown).toBeNull();
});

it("has a move made while the list is read, or saved by the time it has been", async () => {
  main.places.set("Card", at("Card", 1)).set("Menu", at("Menu", 7));
  answers = [{ after: 100 }];
  const reading = read();
  place(at("Card", 2));
  await pass(100);
  await reading;
  expect(shown()).toEqual({ Card: 2, Menu: 7 });
  await pass(500);

  // Read by main before the move, and answered once it's saved.
  answers = [{ after: 1000 }];
  const slow = read();
  await pass(10);
  place(at("Card", 3));
  await pass(1000);
  await slow;
  expect({ saved: saved(), shown: shown() }).toEqual({ saved: { Card: 3, Menu: 7 }, shown: { Card: 3, Menu: 7 } });
});

it("lets go of a deleted workspace's places", async () => {
  answers = [{ fails: "gone" }];
  place(at("Card", 1));
  await pass(500);
  expect(toasts.shown).toBeNull();
  await pass(5000);
  expect(saves).toHaveLength(1);
});

it("saves what's waiting, and what's on its way, as the window closes", async () => {
  const placeFramesNow = vi.fn();
  vi.stubGlobal("window", { electronAPI: { placeFramesNow } });
  answers = [{ before: 1000 }];
  place(at("Card", 1), at("Menu", 1));
  await pass(500);
  place(at("Card", 2));
  savePlacesNow();
  expect(placeFramesNow.mock.calls).toEqual([[ws, [{ ...at("Card", 2), page: P1 }, { ...at("Menu", 1), page: P1 }]]]);
  await pass(5000);
  placeFramesNow.mockClear();
  savePlacesNow();
  expect(placeFramesNow).not.toHaveBeenCalled();
});

const frame = (name: string, x: number) => ({ name, source: "", layout: at(name, x) });

it("puts a new frame where it's given, not where a deleted one of its name was last moved", async () => {
  await read();
  place(at("Card", 5));
  await deleteFrames(queryClient, ws, ["Card"]);
  await createFrames(queryClient, ws, P1, [frame("Card", 1)]);
  await pass(5000);
  // Nor by a save on its way as it's made.
  place(at("Menu", 5));
  await deleteFrames(queryClient, ws, ["Menu"]);
  answers = [{ before: 1000 }];
  await pass(500);
  const made = createFrames(queryClient, ws, P1, [frame("Menu", 2)]);
  await pass(5000);
  await made;
  expect({ shown: shown(), saved: saved() }).toEqual({ shown: { Card: 1, Menu: 2 }, saved: { Card: 1, Menu: 2 } });
});

it("leaves a frame where it was moved when a new one of its name is refused", async () => {
  await read();
  place(at("Card", 5));
  expect((await createFrames(queryClient, ws, P1, [frame("Card", 1)])).isErr()).toBe(true);
  expect(shown()).toEqual({ Card: 5 });
  await pass(500);
  expect(saved()).toEqual({ Card: 5 });
});

it("forgets a failed save of a frame since deleted and made again", async () => {
  await read();
  answers = [{ fails: "before" }];
  place(at("Card", 5));
  await pass(500);
  expect(toasts.shown).not.toBeNull();
  await deleteFrames(queryClient, ws, ["Card"]);
  await createFrames(queryClient, ws, P1, [frame("Card", 1)]);
  expect(toasts.shown).toBeNull();
  await pass(5000);
  expect(saved()).toEqual({ Card: 1 });
});

it("shows a frame the agent wrote as one was being made here", async () => {
  await read();
  const unsubscribe = new QueryObserver(queryClient, { ...framesQuery(ws), staleTime: Infinity }).subscribe(() => {});
  // Its news is being read as the answer to the new one comes.
  answers = [{ after: 100 }, { after: 300 }];
  const making = createFrames(queryClient, ws, P1, [frame("Copy", 1)]);
  main.files.add("Agents");
  void reload();
  await pass(5000);
  await making;
  expect(list().map((f) => f.name).sort()).toEqual(["Agents", "Card", "Copy", "Menu"]);
  unsubscribe();
});

it("keeps a new frame on a list that was being read before it, with no canvas up to read it again", async () => {
  await read();
  answers = [{ after: 1000 }];
  void read();
  await pass(10);
  await createFrames(queryClient, ws, P1, [frame("Copy", 1)]);
  await pass(5000);
  expect(shown()).toEqual({ Copy: 1 });
});

it("keeps a move of a new frame made before main's answer to it", async () => {
  await read();
  answers = [{ after: 300 }];
  const making = createFrames(queryClient, ws, P1, [frame("Copy", 1)]);
  await pass(100);
  await reload();
  await read();
  expect(shown()).toEqual({ Copy: 1 });
  place(at("Copy", 5));
  await pass(5000);
  await making;
  expect({ shown: shown(), saved: saved() }).toEqual({ shown: { Copy: 5 }, saved: { Copy: 5 } });
});

it("leaves a frame where main has it when it's put on another page before its last move here is saved", async () => {
  main.places.set("Card", at("Card", 1)).set("Menu", at("Menu", 1));
  await read();
  place(at("Card", 5), at("Menu", 5));
  main.pages.set("Card", "p2");
  main.places.set("Card", at("Card", 900));
  // Shown there as main has it, before the save and after it.
  await reload();
  await read();
  expect([shown(), list().map((f) => f.page)]).toEqual([{ Card: 900, Menu: 5 }, ["p2", P1]]);
  await pass(500);
  expect(saves).toHaveLength(1);
  expect(saved()).toEqual({ Card: 900, Menu: 5 });
  // Moved on that page, it's saved there.
  placeFrames(queryClient, ws, "p2", [at("Card", 950)]);
  expect(shown()).toEqual({ Card: 950, Menu: 5 });
  await pass(500);
  expect(saved()).toEqual({ Card: 950, Menu: 5 });
});

it("saves where a frame was just put before moving it to another page, after any save on its way", async () => {
  await read();
  answers = [{ before: 100 }];
  place(at("Card", 1));
  await pass(500);
  place(at("Card", 2), at("Menu", 2));
  const moving = moveFrames(ws, { page: "p2", names: ["Card"] });
  await pass(100);
  await moving;
  expect({ saves, page: pageOf("Card"), saved: saved() }).toEqual({
    saves: [[`${ws} Card 1`], [`${ws} Card 2`, `${ws} Menu 2`]],
    page: "p2",
    saved: { Card: 2, Menu: 2 },
  });
  await pass(1000);
  expect(saves).toHaveLength(2);
});

it("shows a place as main has it: the page it was put on isn't part of it", async () => {
  await read();
  place(at("Card", 5));
  expect(list()[0]).toEqual({ name: "Card", page: P1, layout: at("Card", 5) });
  await pass(500);
});

// However the user's moves, new frames and deletes, the agent's files and
// moves to another page, the reads and main's answers fall: a frame on screen
// is always where it was last put, saves never overlap, and once main answers,
// the window has main's frames, on the pages and where main has them.
it("ends with main's frames, each where it was last put", async () => {
  const name = fc.constantFrom("A", "B", "C");
  const ms = fc.constantFrom(0, 20, 100, 499, 500, 700, 1500);
  const step = fc.oneof(
    { weight: 5, arbitrary: fc.record({ move: fc.uniqueArray(name, { minLength: 1 }) }) },
    { weight: 3, arbitrary: fc.record({ create: fc.uniqueArray(name, { minLength: 1, maxLength: 2 }) }) },
    { weight: 3, arbitrary: fc.record({ delete: name }) },
    { weight: 2, arbitrary: fc.record({ agent: name }) },
    { weight: 2, arbitrary: fc.record({ toPage: name }) },
    { weight: 4, arbitrary: fc.record({ pass: ms }) },
    fc.record({ reload: fc.constant(true) }),
    fc.record({ retry: fc.constant(true) }),
  );
  const answer = fc.record({
    before: ms,
    after: ms,
    fails: fc.constantFrom(undefined, undefined, undefined, "before" as const, "after" as const),
  });
  await fc.assert(
    fc.asyncProperty(fc.array(step, { maxLength: 25 }), fc.array(answer, { maxLength: 20 }), async (steps, plan) => {
      start();
      main.files = new Set(["A", "B"]);
      const observer = new QueryObserver(queryClient, framesQuery(ws));
      const unsubscribe = observer.subscribe(() => {});
      await pass(0);
      answers = plan;
      const put = new Map<string, number>();
      // Being made: where one shows is its last place or its new one.
      const making = new Set<string>();
      // Put on another page by the agent: it's where that has it, from when
      // the window hears of it, until it's moved there.
      const taken = new Set<string>();
      const check = () => {
        for (const { name, layout } of list()) if (!making.has(name) && !taken.has(name)) expect([name, layout?.x]).toEqual([name, put.get(name)]);
      };
      // One after the other, as the canvas's undo stack has them.
      let commands: Promise<unknown> = Promise.resolve();
      const command = (run: () => Promise<unknown>) => {
        commands = commands.then(run);
        commands.catch(() => {}); // Thrown where it's awaited, below.
      };
      const news = () => setTimeout(() => void reload(), 100);
      let x = 0;
      for (const s of steps) {
        if ("move" in s) {
          // Only a frame that's on screen.
          const moved = s.move.filter((n) => !making.has(n) && list().some((f) => f.name === n));
          x++;
          for (const n of moved) put.set(n, x);
          for (const n of moved) {
            const { page } = list().find((f) => f.name === n)!;
            if (page === pageOf(n)) taken.delete(n);
            placeFrames(queryClient, ws, page, [at(n, x)]);
          }
        } else if ("create" in s) {
          const to = ++x;
          command(async () => {
            for (const n of s.create) making.add(n);
            const made = await createFrames(queryClient, ws, P1, s.create.map((n) => frame(n, to)));
            if (made.isOk()) {
              for (const n of s.create) {
                put.set(n, to);
                // Unless the agent moved it before main's answer got here.
                if (main.places.get(n)?.x === to) taken.delete(n);
              }
            }
            for (const n of s.create) making.delete(n);
            check();
            news();
          });
        } else if ("delete" in s) command(() => deleteFrames(queryClient, ws, [s.delete]).then(news));
        else if ("agent" in s) {
          if (!main.files.delete(s.agent)) main.files.add(s.agent);
          news();
        } else if ("toPage" in s) {
          main.pages.set(s.toPage, pageOf(s.toPage) === P1 ? "p2" : P1);
          main.places.set(s.toPage, at(s.toPage, ++x));
          taken.add(s.toPage);
          news();
        } else if ("pass" in s) await pass(s.pass);
        else if ("reload" in s) void reload();
        else toasts.shown?.action.onClick();
        check();
      }
      // What's under way ends as planned; then main is well.
      await pass(120_000);
      await commands;
      answers = [];
      toasts.shown?.action.onClick();
      await reload();
      await pass(60_000);
      check();
      expect(list().map((f) => `${f.name} ${f.page}`).sort()).toEqual([...main.files].map((n) => `${n} ${pageOf(n)}`).sort());
      expect(shown()).toEqual(xs([...main.places.values()].filter((l) => main.files.has(l.componentName))));
      expect(mostAtOnce).toBeLessThanOrEqual(1);
      expect(toasts.shown).toBeNull();
      unsubscribe();
    }),
    { numRuns: Number(process.env.RUNS ?? 500) },
  );
});
