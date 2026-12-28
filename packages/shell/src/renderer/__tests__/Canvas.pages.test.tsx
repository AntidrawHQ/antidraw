// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { err, ok } from "neverthrow";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FrameLayout } from "@/renderer/canvas/Canvas";
import type { NewFrame, Page } from "@/main/api";
import type { AppEvent } from "@/shared/app-events";
import { TooltipProvider } from "@/renderer/components/ui/tooltip";
import { useCommentStore } from "@/renderer/comments/store";
import { useInspectorStore } from "@/renderer/inspector/store";
import { useAppKeys } from "@/renderer/keys/__tests__/app-keys";
import { queryKeys } from "@/renderer/lib/query-keys";
import { setCanvasTool, useCanvasToolStore } from "@/renderer/store/canvas-tool";
import { usePagesStore } from "@/renderer/store/pages";
import { useWorkspaceStore } from "@/renderer/store/workspace";

useAppKeys();

// A workspace's pages, each its own canvas: the shell's whole canvas in
// jsdom, over main's API in memory. A frame is a live page in an iframe, so
// what counts is that the same iframe is still there, and never moved in the
// document, which would load it again.

const main = vi.hoisted(() => ({
  pages: [] as Page[],
  frames: new Map<string, { page: string; layout: FrameLayout | null }>(),
}));
const captured = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/renderer/lib/api", async (original) => ({
  ...(await original<object>()),
  watchAppEvents: vi.fn(),
  listPages: async () => ok(main.pages),
  listFrames: async () => ok([...main.frames].map(([name, f]) => ({ name, ...f }))),
  placeFrames: async (_ws: string, places: (FrameLayout & { page: string })[]) => {
    for (const { page, ...layout } of places) {
      const frame = main.frames.get(layout.componentName);
      if (frame?.page === page) frame.layout = layout;
    }
    return ok(true);
  },
  createFrames: async (_ws: string, frames: NewFrame[], page: string) => {
    if (!main.pages.some((p) => p.id === page)) return err({ status: 404, code: "PAGE_NOT_FOUND", message: "no page" });
    const made = frames.map(({ name, layout }) => ({ name, page, layout: { ...layout, componentName: name } }));
    for (const { name, layout } of made) main.frames.set(name, { page, layout });
    return ok(made);
  },
  deleteFrames: async (_ws: string, names: string[]) => {
    for (const name of names) main.frames.delete(name);
    return ok({ deleted: names.map((name) => ({ name, source: `// ${name}` })), failed: [] });
  },
  getComponentSource: async (_ws: string, name: string) => ok({ name, source: `// ${name}` }),
}));
vi.mock("@/renderer/lib/workspace-ops", () => ({
  useDevServerStatus: () => ({ data: { running: true, port: 5173 }, isPending: false }),
  useAutoStartDevServer: () => {},
}));
vi.mock("@/renderer/design/RightPanel", () => ({ RightPanel: () => null, ShowPanel: () => null }));
vi.mock("@/renderer/lib/analytics", () => ({ track: () => {} }));

// What jsdom lacks and React Flow or the canvas reads.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
})) as unknown as typeof window.matchMedia;
// Everything has a size, a frame its own: with none, React Flow would wait to
// measure them before it moved the view.
const windowSize = { width: 1200, height: 800 };
const sizeOf = (side: "width" | "height") => ({
  configurable: true,
  get(this: HTMLElement) {
    return this.classList.contains("react-flow__node") ? parseFloat(this.style[side]) : windowSize[side];
  },
});
Object.defineProperty(HTMLElement.prototype, "offsetWidth", sizeOf("width"));
Object.defineProperty(HTMLElement.prototype, "offsetHeight", sizeOf("height"));
Element.prototype.checkVisibility = function () {
  for (let el = this.parentElement; el; el = el.parentElement) if (el.style.contentVisibility === "hidden") return false;
  return true;
};
// Told of everything it began to observe at once, as a browser does it.
globalThis.ResizeObserver = class {
  private readonly targets = new Set<Element>();
  constructor(private readonly told: ResizeObserverCallback) {}
  observe(target: Element) {
    this.targets.add(target);
    setTimeout(() => {
      const entries = [...this.targets].filter((t) => t.isConnected).map((target) => ({ target }) as ResizeObserverEntry);
      this.targets.clear();
      if (entries.length > 0) this.told(entries, this);
    });
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
  disconnect() {
    this.targets.clear();
  }
};
(globalThis as { DOMMatrixReadOnly?: unknown }).DOMMatrixReadOnly = class {
  m22 = 1;
};
Element.prototype.scrollIntoView = () => {};
notifyManager.setScheduler((notify) => notify());

const { AppCanvas } = await import("@/renderer/Canvas");
const { onAppEvent } = await import("@/renderer/lib/app-events");

const at = (componentName: string, x: number): FrameLayout => ({ componentName, x, y: 0, width: 300, height: 200 });
let root: Root;
let queryClient: QueryClient;
let ws: string;
let workspace = 0;
// Every frame that was taken out of the document, moved ones too.
let removed: string[];
let watching: MutationObserver;

beforeEach(async () => {
  vi.useFakeTimers();
  windowSize.width = 1200;
  main.pages = [
    { id: "p1", name: "Page 1" },
    { id: "p2", name: "Page 2" },
    { id: "p3", name: "Page 3" },
  ];
  main.frames = new Map([
    ["Card", { page: "p1", layout: at("Card", 0) }],
    ["Hero", { page: "p1", layout: at("Hero", 500) }],
    ["Menu", { page: "p2", layout: at("Menu", 0) }],
  ]);
  ws = `ws-${++workspace}`;
  captured.mockClear();
  (window as { electronAPI?: unknown }).electronAPI = { captureThumbnail: captured };
  useWorkspaceStore.setState({ activeWorkspaceId: ws, focusComponentName: null });
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000, gcTime: Infinity } } });
  queryClient.setQueryData(queryKeys.edits.byWorkspace(ws), { edits: [], applied: [] });
  comments();
  document.body.innerHTML = `<div id="root"></div>`;
  root = createRoot(document.getElementById("root")!);
  await act(async () =>
    root.render(
      // As the app is (main.tsx).
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <AppCanvas />
          </TooltipProvider>
        </QueryClientProvider>
      </StrictMode>,
    ),
  );
  await settle();
  removed = [];
  watching = new MutationObserver((changes) => {
    for (const n of changes.flatMap((c) => [...c.removedNodes])) {
      if (n instanceof Element) for (const i of [n, ...n.querySelectorAll("*")]) if (i instanceof HTMLIFrameElement) removed.push(nameOf(i));
    }
  });
  watching.observe(document.body, { childList: true, subtree: true });
});

afterEach(() => {
  watching.disconnect();
  act(() => root.unmount());
  useWorkspaceStore.setState({ activeWorkspaceId: null });
  useInspectorStore.setState({ selection: null });
  setCanvasTool("pointer");
  vi.useRealTimers();
});

const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const settle = async () => {
  for (let i = 0; i < 6; i++) await pass(1);
};
const nameOf = (i: HTMLIFrameElement) => new URL(i.src || "about:blank", "http://x").searchParams.get("componentName") ?? "loading";
const frame = (name: string) => [...document.querySelectorAll("iframe")].find((i) => nameOf(i) === name);
const canvases = () => [...document.querySelectorAll<HTMLElement>(".react-flow")];
const isShown = (canvas: Element) => canvas.parentElement!.style.contentVisibility !== "hidden";
const names = (on: ParentNode) => [...on.querySelectorAll<HTMLElement>(".react-flow__node")].map((n) => n.dataset.id!.slice(0, -2)).sort();
// The frames of the canvas on screen, and of those loaded but hidden.
const loaded = () => ({
  shown: canvases().filter(isShown).map(names),
  hidden: canvases().filter((c) => !isShown(c)).map(names),
});
const open = async (page: string) => {
  act(() => usePagesStore.getState().openPage(ws, page));
  await settle();
};
const news = async (type: "frames.changed" | "pages.changed") => {
  await act(async () => onAppEvent(queryClient, { type, workspaceId: ws } as AppEvent));
  await settle();
};
const node = (name: string) => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${name}-1"]`)!;
const x = (name: string) => Number(/translate\((-?[\d.]+)px/.exec(node(name)?.style.transform ?? "")?.[1]);
const viewOf = (canvas: Element) => canvas.querySelector<HTMLElement>(".react-flow__viewport")!.style.transform;
const pick = async (name: string) => {
  await act(async () => {
    node(name).dispatchEvent(new Event("pointerdown", { bubbles: true }));
    node(name).focus();
    node(name).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
};
const press = async (key: string, init: KeyboardEventInit = {}) => {
  await act(async () => {
    (document.activeElement ?? document).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
  });
  await settle();
};
const undo = () => press("z", { ctrlKey: true });
const redo = () => press("z", { ctrlKey: true, shiftKey: true });
function comments(...on: [id: number, frame: string][]) {
  queryClient.setQueryData(queryKeys.comments.byWorkspace(ws), {
    comments: on.map(([id, componentName]) => ({ id, componentName, x: 1, y: 1, text: "hi", state: "draft", element: null, note: null, conversationId: null })),
    chats: [],
  });
}
const FIFTEEN_MINUTES = 15 * 60_000;

it("loads the open page's frames only, and keeps them as they are, hidden, while another's open", async () => {
  expect(loaded()).toEqual({ shown: [["Card", "Hero"]], hidden: [] });
  const card = frame("Card");
  await open("p2");
  expect(loaded()).toEqual({ shown: [["Menu"]], hidden: [["Card", "Hero"]] });
  const hidden = canvases().find((c) => !isShown(c))!.parentElement!;
  // Out of the way of the one on screen, and of its clicks and focus.
  expect([hidden.style.visibility, hidden.hasAttribute("inert")]).toEqual(["hidden", true]);
  const menu = frame("Menu");
  await open("p1");
  expect(loaded()).toEqual({ shown: [["Card", "Hero"]], hidden: [["Menu"]] });
  expect([frame("Card"), frame("Menu"), removed]).toEqual([card, menu, []]);
});

it("unloads a page 15 minutes after it's left, and not the one that's open", async () => {
  await open("p2");
  await pass(FIFTEEN_MINUTES - 1000);
  expect(loaded().hidden).toEqual([["Card", "Hero"]]);
  // Gone back to in time, it starts again.
  await open("p1");
  await open("p2");
  await pass(FIFTEEN_MINUTES - 1000);
  expect(loaded().hidden).toEqual([["Card", "Hero"]]);
  await pass(2000);
  expect(loaded()).toEqual({ shown: [["Menu"]], hidden: [] });
  await pass(FIFTEEN_MINUTES * 4);
  expect(loaded()).toEqual({ shown: [["Menu"]], hidden: [] });

  await open("p1");
  expect(loaded()).toEqual({ shown: [["Card", "Hero"]], hidden: [["Menu"]] });
});

it("opens an unloaded page where its view was, and the workspace's others where theirs are", async () => {
  const wheel = async (deltaX: number) => {
    await act(async () =>
      canvases().find(isShown)!.querySelector(".react-flow__pane")!.dispatchEvent(
        new WheelEvent("wheel", { deltaX, deltaY: 0, bubbles: true, cancelable: true }),
      ),
    );
    await pass(500);
    return viewOf(canvases().find(isShown)!);
  };
  const one = await wheel(130);
  await open("p2");
  const two = await wheel(-70);
  expect(one).not.toBe(two);
  await pass(FIFTEEN_MINUTES);
  await open("p1");
  expect(viewOf(canvases().find(isShown)!)).toBe(one);
  await open("p2");
  expect(viewOf(canvases().find(isShown)!)).toBe(two);
});

it("leaves the frames where they are in the document as pages are reordered, made and deleted", async () => {
  await open("p2");
  await open("p3");
  const [one, two, three] = main.pages;
  main.pages = [three!, two!, one!];
  await news("pages.changed");
  main.pages = [{ id: "p4", name: "Page 4" }, two!, one!];
  await news("pages.changed");
  // Its page deleted, the window goes to the first.
  await open("p4");
  main.pages = [two!, one!];
  await news("pages.changed");
  expect(loaded()).toEqual({ shown: [["Menu"]], hidden: [["Card", "Hero"]] });
  expect(removed).toEqual([]);
});

it("opens the page of a frame it's asked to go to", async () => {
  const go = async (name: string) => {
    act(() => useWorkspaceStore.getState().setFocusComponentName(name));
    await settle();
    expect(useWorkspaceStore.getState().focusComponentName).toBeNull();
    return loaded().shown[0];
  };
  expect(await go("Menu")).toEqual(["Menu"]);
  expect(await go("Card")).toEqual(["Card", "Hero"]);
  expect(await go("Hero")).toEqual(["Card", "Hero"]);
  expect(await go("Nowhere")).toEqual(["Card", "Hero"]);
});

it("goes to a frame by the size the canvas has now, not the one it was hidden with", async () => {
  const goTo = async (name: string) => {
    act(() => useWorkspaceStore.getState().setFocusComponentName(name, true));
    await settle();
    // React Flow fits the view on the next animation frame.
    await pass(50);
    return viewOf(canvases().find(isShown)!);
  };
  const wide = await goTo("Card");
  await open("p2");
  windowSize.width = 600;
  const narrow = await goTo("Card");
  expect(narrow).not.toBe(wide);
  // As it is for a canvas that was never another size.
  await open("p2");
  await pass(FIFTEEN_MINUTES);
  expect(await goTo("Card")).toBe(narrow);
});

it("doesn't have the open page's frames wait for a hidden page's, or for ones that moved", async () => {
  const on = (page: string, ...names: string[]) => {
    for (const [i, name] of names.entries()) main.frames.set(name, { page, layout: at(name, i * 400) });
  };
  const some = (name: string) => Array.from({ length: 10 }, (_, i) => `${name}${i}`);
  const loading = (names: string[]) => names.filter((name) => frame(name)).length;
  const event = async (type: "load" | "component-size", names: string[]) => {
    await act(async () => {
      for (const name of names) {
        if (type === "load") frame(name)!.dispatchEvent(new Event("load"));
        else {
          const data = { type, componentName: name, width: 300, height: 200 };
          window.dispatchEvent(new MessageEvent("message", { origin: "https://localhost:5173", data }));
        }
      }
    });
    await settle();
  };
  // Those there are loaded, and out of the way.
  await open("p2");
  await open("p1");
  await event("component-size", ["Card", "Hero", "Menu"]);
  // Ten load at once: the hidden page's first, whose pages load but which
  // can't render, and so never say they have.
  const [hidden, shown] = [some("Hidden"), some("Shown")];
  on("p1", ...hidden);
  await news("frames.changed");
  expect(loading(hidden)).toBe(10);
  await open("p2");
  on("p2", ...shown);
  await news("frames.changed");
  expect(loading(shown)).toBe(0);
  await event("load", hidden);
  expect(loading(shown)).toBe(10);

  // All of them to the other page while they load: there they load again, and
  // each that has makes way for the next, as anywhere.
  on("p1", ...shown);
  await news("frames.changed");
  const next = some("Next");
  on("p1", ...next);
  await news("frames.changed");
  await open("p1");
  expect([loading(shown), loading(next)]).toEqual([10, 0]);
  await event("component-size", shown);
  expect(loading(next)).toBe(10);
});

it("shows what main says of the frames on a hidden page, and moves one from page to page", async () => {
  await open("p2");
  main.frames.set("New", { page: "p1", layout: at("New", 900) });
  main.frames.delete("Hero");
  await news("frames.changed");
  expect(loaded()).toEqual({ shown: [["Menu"]], hidden: [["Card", "New"]] });
  main.frames.get("Card")!.page = "p2";
  main.frames.get("Card")!.layout = at("Card", 700);
  await news("frames.changed");
  expect(loaded()).toEqual({ shown: [["Card", "Menu"]], hidden: [["New"]] });
  expect(x("Card")).toBe(700);
  // There, it's loaded, and answers as any frame does.
  expect(frame("Card")).toBeDefined();
});

it("puts what's pasted and duplicated on the open page", async () => {
  const clip = new Map<string, string>();
  const clipboard = async (type: "copy" | "cut" | "paste") => {
    await act(async () => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: { getData: (t: string) => clip.get(t) ?? "", setData: (t: string, v: string) => void clip.set(t, v) },
      });
      document.dispatchEvent(event);
    });
    await settle();
  };
  const pageOf = (name: string) => main.frames.get(name)?.page;
  await pick("Hero");
  await clipboard("copy");
  await open("p2");
  await clipboard("paste");
  await clipboard("paste");
  expect([pageOf("Hero"), pageOf("HeroCopy"), pageOf("HeroCopy2")]).toEqual(["p1", "p2", "p2"]);
  // Not on top of each other.
  expect(x("HeroCopy2")).toBeGreaterThan(x("HeroCopy"));
  await press("d", { ctrlKey: true });
  expect(pageOf("HeroCopy3")).toBe("p2");
  // Cut from one and pasted on another, it's the same frame, moved.
  await open("p1");
  await pick("Card");
  await clipboard("cut");
  await open("p2");
  await clipboard("paste");
  expect(pageOf("Card")).toBe("p2");
  await undo();
  await undo();
  expect(pageOf("Card")).toBe("p1");
  expect(loaded().shown).toEqual([["Card", "Hero"]]);
});

it("undoes a change on the page it was made on, opening it, one that's unloaded too", async () => {
  await open("p2");
  await pick("Menu");
  await press("ArrowRight");
  // Still being made as the page is left: it's undone all the same.
  const moved = x("Menu");
  expect(moved).toBeGreaterThan(0);
  await open("p1");
  await pass(1000);
  expect(main.frames.get("Menu")!.layout!.x).toBe(moved);
  await undo();
  expect([loaded().shown, x("Menu")]).toEqual([[["Menu"]], 0]);
  await open("p1");
  await pass(FIFTEEN_MINUTES);
  expect(loaded().hidden).toEqual([]);
  await redo();
  expect([loaded().shown, x("Menu")]).toEqual([[["Menu"]], moved]);

  await pick("Menu");
  await press("Delete");
  expect(main.frames.has("Menu")).toBe(false);
  await open("p1");
  await undo();
  expect([loaded().shown, main.frames.get("Menu")?.page, x("Menu")]).toEqual([[["Menu"]], "p2", moved]);
});

it("undoes a delete on the open page when its own has been deleted since", async () => {
  await open("p2");
  await pick("Menu");
  await press("Delete");
  main.pages = main.pages.filter((p) => p.id !== "p2");
  await news("pages.changed");
  await undo();
  expect([loaded().shown, main.frames.get("Menu")?.page]).toEqual([[["Card", "Hero", "Menu"]], "p1"]);
});

it("takes a frame it made away wherever that is now, and leaves the place of one that has moved page", async () => {
  await pick("Card");
  await press("ArrowRight");
  await pass(1000);
  main.frames.get("Card")!.page = "p2";
  main.frames.get("Card")!.layout = at("Card", 700);
  await news("frames.changed");
  await undo();
  await pass(1000);
  expect([loaded().shown, main.frames.get("Card")!.layout!.x]).toEqual([[["Hero"]], 700]);

  await pick("Hero");
  await press("d", { ctrlKey: true });
  main.frames.get("HeroCopy")!.page = "p3";
  await news("frames.changed");
  await undo();
  expect(main.frames.has("HeroCopy")).toBe(false);
  await redo();
  expect(main.frames.get("HeroCopy")?.page).toBe("p3");
});

it("closes the comment and the selection left behind on another page, and opens the page of one that's opened", async () => {
  comments([1, "Menu"], [2, "Card"]);
  await settle();
  expect(["Menu", "Card", "Nowhere"].map((f) => useCommentStore.getState().onCanvas(f))).toEqual([true, true, false]);
  act(() => setCanvasTool("comment"));
  act(() => useCommentStore.getState().setOpened({ id: 1, edit: false }));
  await settle();
  expect([loaded().shown, useCommentStore.getState().opened?.id]).toEqual([[["Menu"]], 1]);

  useInspectorStore.setState({ selection: { frame: "Menu", info: { ref: {} } } as never });
  act(() => useCommentStore.getState().setBox({ frame: "Menu", pos: { x: 1, y: 1 }, element: null }));
  await open("p1");
  const { opened, box } = useCommentStore.getState();
  expect({ shown: loaded().shown, opened, box, selection: useInspectorStore.getState().selection }).toEqual({
    shown: [["Card", "Hero"]],
    opened: null,
    box: null,
    selection: null,
  });
  // The tool is the workspace's, not the page's.
  expect(useCanvasToolStore.getState().tool).toBe("comment");

  // On a frame that's deleted, it stays: it says what was done.
  act(() => useCommentStore.getState().setOpened({ id: 2, edit: false }));
  main.frames.delete("Card");
  await news("frames.changed");
  expect(useCommentStore.getState().opened?.id).toBe(2);
});

it("shows a comment on another page there at once, with no flight to it", async () => {
  main.frames.set("Far", { page: "p2", layout: at("Far", 9000) });
  await news("frames.changed");
  comments([1, "Far"]);
  await settle();
  act(() => useCommentStore.getState().setOpened({ id: 1, edit: false }));
  await settle();
  await pass(50);
  const there = viewOf(canvases().find(isShown)!);
  await pass(1000);
  expect(viewOf(canvases().find(isShown)!)).toBe(there);
  // To that frame, and not a view of them all.
  expect(there).toContain("scale(3.08)");
});

it("leaves a hidden page's canvas out of the keys", async () => {
  await open("p2");
  const panes = () => {
    const pane = (shown: boolean) => canvases().find((c) => isShown(c) === shown)!.querySelector(".react-flow__pane")!.className;
    return { shown: pane(true), hidden: pane(false) };
  };
  const before = panes();
  // Held, Space has a drag move the view.
  await act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true })));
  const held = panes();
  await act(async () => void document.dispatchEvent(new KeyboardEvent("keyup", { key: " ", code: "Space", bubbles: true })));
  expect(held.shown).not.toBe(before.shown);
  expect(held.hidden).toBe(before.hidden);
});

it("keeps find open from page to page", async () => {
  await press("f", { ctrlKey: true });
  const input = document.querySelector<HTMLInputElement>("input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "menu");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press("Enter");
  expect(loaded().shown).toEqual([["Menu"]]);
  expect(document.querySelector("input")).toBe(input);
});

it("takes the thumbnail of the page on screen, once more as it's switched to", async () => {
  await pass(10_000);
  captured.mockClear();
  await open("p2");
  await pass(10_000);
  captured.mockClear();
  await open("p1");
  await pass(10_000);
  expect(captured).toHaveBeenCalledTimes(1);
  // A hidden page's frame loading isn't a change to it.
  captured.mockClear();
  act(() => void frame("Menu")!.dispatchEvent(new Event("load")));
  await pass(10_000);
  expect(captured).not.toHaveBeenCalled();
});

it("opens each workspace on the page it was left on, all of it loaded afresh", async () => {
  await open("p2");
  const menu = frame("Menu");
  act(() => useWorkspaceStore.setState({ activeWorkspaceId: `${ws}-b` }));
  await settle();
  expect(loaded()).toEqual({ shown: [["Card", "Hero"]], hidden: [] });
  act(() => useWorkspaceStore.setState({ activeWorkspaceId: ws }));
  await settle();
  expect(loaded()).toEqual({ shown: [["Menu"]], hidden: [] });
  expect(frame("Menu")).not.toBe(menu);
});
