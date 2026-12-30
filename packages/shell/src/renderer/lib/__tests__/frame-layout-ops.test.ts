// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient } from "@tanstack/react-query";
import fc from "fast-check";
import { err, ok } from "neverthrow";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FrameLayout } from "@/renderer/canvas/Canvas";
import type { FrameLayoutData } from "../api";

// Where frames are, from the canvas to main: main stands in, in memory, and
// answers as late, or as badly, as a test says.

type Answer = { before?: number; after?: number; fails?: "before" | "after" | "gone" };
const main = new Map<string, FrameLayout>();
let answers: Answer[] = [];
let saves: string[][] = [];
let savingNow = 0;
let mostAtOnce = 0;
const wait = async (ms = 0) => void (ms && (await new Promise((resolve) => setTimeout(resolve, ms))));
const failed = err({ status: 500 as const, code: "DB_ERROR", message: "no" });

vi.mock("../api", () => ({
  placeFrames: async (ws: string, places: FrameLayout[]) => {
    const { before, after, fails } = answers.shift() ?? {};
    saves.push(places.map((p) => `${ws} ${p.componentName} ${p.x}`));
    mostAtOnce = Math.max(mostAtOnce, ++savingNow);
    await wait(before);
    // "after": it's saved, and the answer is lost.
    if (!fails || fails === "after") for (const p of places) main.set(`${ws} ${p.componentName}`, structuredClone(p));
    await wait(after);
    savingNow--;
    if (fails === "gone") return err({ status: 404 as const, code: "NOT_FOUND", message: "gone" });
    return fails ? failed : ok(true);
  },
  getFrameLayouts: async (ws: string) => {
    const { before, after, fails } = answers.shift() ?? {};
    await wait(before);
    const read = [...main].filter(([key]) => key.startsWith(`${ws} `)).map(([, l]) => ({ ...l, workspaceId: ws }));
    await wait(after);
    return fails ? failed : ok(read);
  },
}));
type Toast = { action: { onClick: (event: { preventDefault: () => void }) => void } };
const toasts = vi.hoisted(() => ({ shown: null as null | Toast }));
vi.mock("sonner", () => ({
  toast: Object.assign((_text: string, options: typeof toasts.shown) => (toasts.shown = options), {
    dismiss: () => (toasts.shown = null),
  }),
}));
vi.mock("@/renderer/comments/pieces", () => ({ FLOAT: "", floatShadow: {} }));

const { frameLayoutsQuery, placeFrames, useSavePlacesOnClose } = await import("../frame-layout-ops");

let queryClient: QueryClient;
let workspace = 0;
let ws: string;
const start = () => {
  main.clear();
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
const place = (...places: FrameLayout[]) => placeFrames(queryClient, ws, places);
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const read = () => queryClient.fetchQuery(frameLayoutsQuery(ws)).catch(() => {}); // Dropped by a move.
const xs = (list: Iterable<FrameLayout>) => Object.fromEntries([...list].map((l) => [l.componentName, l.x]).sort());
// As sonner has it: a click closes the toast, whatever's shown in it since,
// unless it's told not to.
const tryAgain = () => {
  if (!toasts.shown) return;
  let closes = true;
  toasts.shown.action.onClick({ preventDefault: () => (closes = false) });
  if (closes) setTimeout(() => (toasts.shown = null), 200);
};
const shown = () => xs(queryClient.getQueryData<FrameLayoutData[]>(frameLayoutsQuery(ws).queryKey) ?? []);
const saved = () => xs(main.values());

it("shows a move at once, and saves a drag once, its frames only, when it pauses", async () => {
  main.set(`${ws} Menu`, at("Menu", 7));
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
  placeFrames(queryClient, `${ws}-b`, [at("Card", 2)]);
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
  answers = [{ fails: "before" }, { fails: "before" }, { fails: "before" }];
  place(at("Card", 1), at("Menu", 1));
  await pass(500);
  expect(toasts.shown).not.toBeNull();
  expect(shown()).toEqual({ Card: 1, Menu: 1 });

  place(at("Card", 2));
  await pass(500);
  expect(saves[1]).toEqual([`${ws} Card 2`, `${ws} Menu 1`]);

  tryAgain();
  await pass(1000);
  expect(saved()).toEqual({});
  expect(toasts.shown).not.toBeNull();

  tryAgain();
  await pass(0);
  expect(saved()).toEqual({ Card: 2, Menu: 1 });
  expect(toasts.shown).toBeNull();
});

it("has a move made before the places were read, among them", async () => {
  main.set(`${ws} Card`, at("Card", 1)).set(`${ws} Menu`, at("Menu", 7));
  answers = [{ after: 100 }];
  const reading = read();
  place(at("Card", 2));
  await pass(100);
  await reading;
  expect(shown()).toEqual({ Card: 2, Menu: 7 });
  await pass(500);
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
  vi.stubGlobal("electronAPI", { placeFramesNow });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const Window = () => (useSavePlacesOnClose(), null);
  act(() => root.render(createElement(Window)));
  const close = () => window.dispatchEvent(new Event("beforeunload"));
  answers = [{ before: 1000 }];
  place(at("Card", 1), at("Menu", 1));
  await pass(500);
  place(at("Card", 2));
  close();
  expect(placeFramesNow.mock.calls).toEqual([[ws, [at("Card", 2), at("Menu", 1)]]]);
  await pass(5000);
  placeFramesNow.mockClear();
  close();
  expect(placeFramesNow).not.toHaveBeenCalled();
  act(() => root.unmount());
});

// However the moves, the reads and main's answers fall: what's on screen is
// always the last move, saves never overlap, and once main answers, what's
// saved is what's on screen.
it("ends with what's on screen saved", async () => {
  const name = fc.constantFrom("A", "B", "C");
  const ms = fc.constantFrom(0, 100, 499, 500, 700, 1500);
  const step = fc.oneof(
    { weight: 4, arbitrary: fc.record({ move: fc.uniqueArray(name, { minLength: 1 }) }) },
    { weight: 3, arbitrary: fc.record({ pass: ms }) },
    fc.record({ read: fc.constant(true) }),
    fc.record({ retry: fc.constant(true) }),
  );
  const answer = fc.record({
    before: ms,
    after: ms,
    fails: fc.constantFrom(undefined, undefined, "before" as const, "after" as const),
  });
  await fc.assert(
    fc.asyncProperty(fc.array(step, { maxLength: 25 }), fc.array(answer, { maxLength: 15 }), async (steps, plan) => {
      start();
      await read();
      answers = plan;
      const moved: Record<string, number> = {};
      let x = 0;
      for (const s of steps) {
        if ("move" in s) {
          x++;
          for (const n of s.move) moved[n] = x;
          place(...s.move.map((n) => at(n, x)));
        } else if ("pass" in s) await pass(s.pass);
        else if ("read" in s) void read();
        else tryAgain();
        expect(shown()).toEqual(Object.fromEntries(Object.entries(moved).sort()));
      }
      // What's under way ends as planned; then main is well.
      await pass(60_000);
      answers = [];
      tryAgain();
      await pass(60_000);
      expect(shown()).toEqual(saved());
      expect(saved()).toEqual(Object.fromEntries(Object.entries(moved).sort()));
      expect(mostAtOnce).toBeLessThanOrEqual(1);
      expect(toasts.shown).toBeNull();
    }),
    { numRuns: 300 },
  );
});
