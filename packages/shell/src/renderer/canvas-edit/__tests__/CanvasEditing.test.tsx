// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ReactFlowProvider, useStoreApi } from "@xyflow/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ok, err } from "neverthrow";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { FrameLayout } from "@/renderer/canvas/Canvas";
import type { NewFrame } from "@/main/api";
import { useInspectorStore } from "@/renderer/inspector/store";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { useAppKeys } from "@/renderer/keys/__tests__/app-keys";
import { useCanvasToolStore } from "@/renderer/store/canvas-tool";

useAppKeys();

// The shell's editing of the canvas, over the real canvas in jsdom: what the
// clipboard and the keys ask of the files (mocked: the API), and
// where the frames they make land.

const api = vi.hoisted(() => ({
  createFrames: vi.fn(),
  deleteFrames: vi.fn(),
  listFrames: vi.fn(),
  getComponentSource: vi.fn(),
  placeFrames: vi.fn(),
}));
vi.mock("@/renderer/lib/api", async (original) => ({ ...(await original<object>()), ...api }));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  (globalThis as { DOMMatrixReadOnly?: unknown }).DOMMatrixReadOnly = class {
    m22 = 1;
  };
});

const savedLayouts: FrameLayout[] = [
  { componentName: "Card", x: 10, y: 20, width: 300, height: 200 },
  { componentName: "Hero", x: 600, y: 20, width: 300, height: 200 },
];
// Main's: the files, and where frames are.
const files = new Map<string, string>();
const places = new Map<string, FrameLayout>();
beforeEach(() => {
  files.clear();
  places.clear();
  for (const layout of savedLayouts) places.set(layout.componentName, layout);
  files.set("Card", "// Card\n");
  files.set("Hero", "// Hero\n");
  api.getComponentSource.mockImplementation(async (_ws: string, name: string) =>
    files.has(name) ? ok({ name, source: files.get(name)! }) : err({ status: 404, code: "NOT_FOUND", message: "gone" }),
  );
  api.listFrames.mockImplementation(async () =>
    ok([...files.keys()].map((name) => ({ name, page: "p1", layout: places.get(name) ?? null }))),
  );
  api.placeFrames.mockImplementation(async (_ws: string, layouts: FrameLayout[]) => {
    for (const layout of layouts) places.set(layout.componentName, layout);
    return ok(undefined);
  });
  api.createFrames.mockImplementation(async (_ws: string, frames: NewFrame[]) => {
    const taken = frames.find((c) => files.has(c.name));
    if (taken) return err({ status: 409, code: "EXISTS", message: `${taken.name} is already on the canvas` });
    for (const { name, source, layout } of frames) {
      files.set(name, source);
      places.set(name, { ...layout, componentName: name });
    }
    return ok(frames.map(({ name, layout }) => ({ name, page: "p1", layout: { ...layout, componentName: name } })));
  });
  api.deleteFrames.mockImplementation(async (_ws: string, names: string[]) => {
    const deleted = names.map((name) => ({ name, source: files.get(name)! }));
    for (const name of names) files.delete(name);
    return ok({ deleted, failed: [] });
  });
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

let workspace = 0;

// The canvas as the shell has it, on the app's own list of frames. `sync` is
// the watcher's news: the list read again from main.
async function renderEditing({ withFind = false }: { withFind?: boolean } = {}) {
  const { Canvas } = await import("@/renderer/canvas/Canvas");
  const { CanvasEditing } = await import("../CanvasEditing");
  const { CanvasFind } = await import("@/renderer/canvas-find/CanvasFind");
  const { framesQuery, useFrameLayouts, useFrameNames, usePlaceFrames } = await import("@/renderer/lib/frame-ops");
  // Each test its own workspace: the undo stacks are the app's.
  const workspaceId = `ws-${++workspace}`;
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const { queryKey } = framesQuery(workspaceId);
  await queryClient.fetchQuery({ queryKey, queryFn: async () => (await api.listFrames())._unsafeUnwrap() });
  // React Flow's own state, for a test that sets what a held key would.
  const flow: { store?: ReturnType<typeof useStoreApi> } = {};
  const CatchStore = () => {
    flow.store = useStoreApi();
    return null;
  };
  const Host = () => {
    const { data: components = [] } = useFrameNames(workspaceId);
    const { data: layouts } = useFrameLayouts(workspaceId);
    // As the shell saves them: a move is still made when the canvas is next up.
    const saveLayouts = usePlaceFrames(workspaceId);
    return (
      <Canvas
        components={components}
        savedLayouts={layouts}
        frameUrl={(name) => `https://site.test/preview?componentName=${name}`}
        onLayoutsChange={saveLayouts}
        onFullscreen={() => {}}
      >
        <CanvasEditing workspaceId={workspaceId} />
        {withFind && <CanvasFind components={components} />}
        <CatchStore />
      </Canvas>
    );
  };
  const outside = document.body.appendChild(document.createElement("textarea"));
  const mount = async () => {
    const container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    await act(async () =>
      root!.render(
        <QueryClientProvider client={queryClient}>
          <ReactFlowProvider>
            {/* The canvas's size in the window. */}
            <div style={{ width: 1200, height: 800 }}>
              <Host />
            </div>
          </ReactFlowProvider>
        </QueryClientProvider>,
      ),
    );
  };
  await mount();
  return {
    sync: () => act(async () => queryClient.invalidateQueries({ queryKey })),
    // The canvas down and up again (the dev server restarted), on what the
    // app knows now.
    remount: async () => {
      act(() => root?.unmount());
      await mount();
    },
    // Where the app has a frame.
    listed: (name: string) => queryClient.getQueryData(queryKey)?.find((f) => f.name === name)?.layout,
    outside,
    flow,
  };
}

const node = (name: string) => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${name}-1"]`)!;
const positions = () =>
  Object.fromEntries(
    [...document.querySelectorAll<HTMLElement>(".react-flow__node")].map((n) => [n.dataset.id, n.style.transform]),
  );
const selected = () =>
  [...document.querySelectorAll<HTMLElement>(".react-flow__node.selected")].map((n) => n.dataset.id);

// A press on the frame, and Enter, which selects it.
const pick = (name: string) =>
  act(async () => {
    node(name).dispatchEvent(new Event("pointerdown", { bubbles: true }));
    node(name).focus();
    node(name).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });

const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.activeElement ?? document) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
  });

// jsdom has no DataTransfer: the clipboard's, as a page sees it.
const clipboard = () => {
  const data = new Map<string, string>();
  return {
    data,
    getData: (type: string) => data.get(type) ?? "",
    setData: (type: string, value: string) => void data.set(type, value),
    get types() {
      return [...data.keys()];
    },
  };
};
// A change made, and drawn: its file written, and the canvas showing it.
// Each turn its own act: what one draws, the next goes on from.
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
};
const clipboardEvent = async (type: "copy" | "cut" | "paste", clipboardData: ReturnType<typeof clipboard>) => {
  await act(async () => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: clipboardData });
    document.dispatchEvent(event);
  });
  await settle();
};

it("copies the selected frame and pastes it beside it, as a new file, selected", async () => {
  const canvas = await renderEditing();
  await pick("Card");
  const data = clipboard();
  await clipboardEvent("copy", data);
  await clipboardEvent("paste", data);
  await canvas.sync();
  expect({
    // Its id, which a paste knows it by, and its names, for a paste elsewhere.
    clipboard: { ...Object.fromEntries(data.data), "application/x-antidraw-frames": data.getData("application/x-antidraw-frames").length },
    created: api.createFrames.mock.calls.map(([, c]) => c),
    at: positions()["CardCopy-1"],
    selected: selected(),
  }).toMatchInlineSnapshot(`
    {
      "at": "translate(50px,60px)",
      "clipboard": {
        "application/x-antidraw-frames": 36,
        "text/plain": "Card",
      },
      "created": [
        [
          {
            "layout": {
              "componentName": "CardCopy",
              "height": 200,
              "width": 300,
              "x": 50,
              "y": 60,
            },
            "name": "CardCopy",
            "source": "// Card
    ",
          },
        ],
      ],
      "selected": [
        "CardCopy-1",
      ],
    }
  `);
});

it("saves a pasted frame's place, though the canvas goes before it's there", async () => {
  const canvas = await renderEditing();
  const write = api.createFrames.getMockImplementation()!;
  let written = () => {};
  api.createFrames.mockImplementationOnce(async (...args) => {
    await new Promise<void>((resolve) => (written = resolve));
    return write(...args);
  });
  await pick("Card");
  await press("d", { ctrlKey: true });
  await settle();
  act(() => root!.unmount());
  root = undefined;
  written();
  await settle();
  expect(places.get("CardCopy")).toMatchObject({ x: 50, y: 60 });
  await canvas.remount();
  expect(positions()["CardCopy-1"]).toBe("translate(50px,60px)");
});

it.each(["up", "gone", "back"])("saves a pasted frame where it's been moved to by the time its file's write is answered, its canvas %s", async (then) => {
  const canvas = await renderEditing();
  const write = api.createFrames.getMockImplementation()!;
  let answer = () => {};
  api.createFrames.mockImplementationOnce(async (...args) => {
    const result = await write(...args);
    await new Promise<void>((resolve) => (answer = resolve));
    return result;
  });
  await pick("Card");
  await press("d", { ctrlKey: true });
  await settle();
  await canvas.sync();
  await settle();
  await pick("CardCopy");
  await press("ArrowRight");
  expect(positions()["CardCopy-1"]).toBe("translate(55px,60px)");
  if (then === "back") await canvas.remount();
  if (then === "gone") {
    act(() => root!.unmount());
    root = undefined;
  }
  answer();
  await settle();
  expect(canvas.listed("CardCopy")).toMatchObject({ x: 55, y: 60 });
  await vi.waitFor(() => expect(places.get("CardCopy")).toMatchObject({ x: 55, y: 60 }), 2000);
});

it("leaves the page's clipboard be with nothing selected, and text copied since", async () => {
  await renderEditing();
  await pick("Card");
  const copied = clipboard();
  await clipboardEvent("copy", copied);
  const text = clipboard();
  text.setData("text/plain", "some text");
  await clipboardEvent("paste", text);
  expect(api.createFrames).not.toHaveBeenCalled();
});

it("deletes the selected frame to the trash, and undo writes it back where it was", async () => {
  const canvas = await renderEditing();
  await pick("Card");
  await press("Delete");
  await settle();
  await canvas.sync();
  const afterDelete = Object.keys(positions());
  await press("z", { ctrlKey: true });
  await settle();
  await canvas.sync();
  expect({
    deleted: api.deleteFrames.mock.calls.map(([, names]) => names),
    afterDelete,
    restored: api.createFrames.mock.calls.map(([, c]) => c),
    at: positions()["Card-1"],
  }).toMatchInlineSnapshot(`
    {
      "afterDelete": [
        "Hero-1",
      ],
      "at": "translate(10px,20px)",
      "deleted": [
        [
          "Card",
        ],
      ],
      "restored": [
        [
          {
            "layout": {
              "componentName": "Card",
              "height": 200,
              "width": 300,
              "x": 10,
              "y": 20,
            },
            "name": "Card",
            "source": "// Card
    ",
          },
        ],
      ],
    }
  `);
});

it("undoes a paste only if the pasted file is as it was written", async () => {
  const canvas = await renderEditing();
  await pick("Card");
  const data = clipboard();
  await clipboardEvent("copy", data);
  await clipboardEvent("paste", data);
  await canvas.sync();
  await press("z", { ctrlKey: true });
  await settle();
  expect(api.deleteFrames.mock.calls.map(([, names, expected]) => ({ names, expected }))).toMatchInlineSnapshot(`
    [
      {
        "expected": [
          {
            "name": "CardCopy",
            "source": "// Card
    ",
          },
        ],
        "names": [
          "CardCopy",
        ],
      },
    ]
  `);
});

it("undoes and redoes a move made with the arrow keys", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await renderEditing();
    await pick("Hero");
    await press("ArrowRight");
    await press("ArrowRight");
    const moved = positions()["Hero-1"];
    await press("z", { ctrlKey: true });
    const undone = positions()["Hero-1"];
    await press("z", { ctrlKey: true, shiftKey: true });
    expect({ moved, undone, redone: positions()["Hero-1"] }).toMatchInlineSnapshot(`
      {
        "moved": "translate(610px,20px)",
        "redone": "translate(610px,20px)",
        "undone": "translate(600px,20px)",
      }
    `);
  } finally {
    vi.useRealTimers();
  }
});

it("leaves the keys to a text field being typed in", async () => {
  const canvas = await renderEditing();
  await pick("Card");
  canvas.outside.focus();
  await press("Delete", {}, canvas.outside);
  await press("a", { ctrlKey: true }, canvas.outside);
  await press("d", { ctrlKey: true }, canvas.outside);
  expect({ deleted: api.deleteFrames.mock.calls.length, created: api.createFrames.mock.calls.length, selected: selected() })
    .toEqual({ deleted: 0, created: 0, selected: ["Card-1"] });
});

it("acts on the canvas with the focus on nothing, not only from a frame", async () => {
  await renderEditing();
  await pick("Card");
  // Nothing focused (a field let go): the canvas's keys work, as they do from
  // a chat row (keys/__tests__/dispatcher.test.ts).
  await act(async () => (document.activeElement as HTMLElement | null)?.blur());
  await press("d", { ctrlKey: true }, document.body);
  expect(api.createFrames.mock.calls.length).toBe(1);
});

it("has its keys from the start, before any press", async () => {
  await renderEditing();
  await press("a", { ctrlKey: true }, document.body);
  expect(selected()).toEqual(["Card-1", "Hero-1"]);
});

it("selects all, clears the selection, and steps from frame to frame", async () => {
  await renderEditing();
  await pick("Card");
  await press("a", { ctrlKey: true });
  const all = selected();
  await press("Escape");
  const none = selected();
  await press("Tab");
  const first = selected();
  await press("Tab");
  const second = selected();
  await press("Tab", { shiftKey: true });
  expect({ all, none, first, second, back: selected() }).toEqual({
    all: ["Card-1", "Hero-1"],
    none: [],
    first: ["Card-1"],
    second: ["Hero-1"],
    back: ["Card-1"],
  });
});

it("cuts a frame and pastes it back under its own name, and one undo each", async () => {
  const canvas = await renderEditing();
  await pick("Card");
  const data = clipboard();
  await clipboardEvent("cut", data);
  await canvas.sync();
  const afterCut = Object.keys(positions());
  await clipboardEvent("paste", data);
  await canvas.sync();
  const pasted = api.createFrames.mock.calls.map(([, c]) => c.map((x: { name: string }) => x.name));
  // Undo the paste, then the cut.
  await press("z", { ctrlKey: true });
  await settle();
  await canvas.sync();
  await press("z", { ctrlKey: true });
  await settle();
  await canvas.sync();
  expect({ afterCut, pasted, files: [...files.keys()].sort(), at: positions()["Card-1"] }).toEqual({
    afterCut: ["Hero-1"],
    pasted: [["Card"]],
    files: ["Card", "Hero"],
    at: "translate(10px,20px)",
  });
});

it("gives each of two duplicates pressed one after the other its own name", async () => {
  await renderEditing();
  await pick("Card");
  // The second before the first is written, let alone drawn.
  await act(async () => {
    for (let i = 0; i < 2; i++) {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "d", ctrlKey: true, bubbles: true, cancelable: true }));
    }
  });
  await settle();
  expect({
    created: api.createFrames.mock.calls.map(([, c]) => c.map((x: { name: string }) => x.name)),
    // The second is of the first's copy, selected by then: further on, not under it.
    at: [positions()["CardCopy-1"], positions()["CardCopy2-1"]],
    selected: selected(),
  }).toEqual({
    created: [["CardCopy"], ["CardCopy2"]],
    at: ["translate(50px,60px)", "translate(90px,100px)"],
    selected: ["CardCopy2-1"],
  });
});

it("undoes a delete and the move before it, pressed one after the other, back to where the frame began", async () => {
  await renderEditing();
  await pick("Hero");
  await press("ArrowRight");
  await press("ArrowRight");
  await press("Delete");
  await settle();
  const deleted = Object.keys(positions());
  // The second undo before the first has its frame back on the canvas.
  await act(async () => {
    for (let i = 0; i < 2; i++) {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    }
  });
  await settle();
  const undone = positions()["Hero-1"];
  await press("z", { ctrlKey: true, shiftKey: true }, document.body);
  await settle();
  expect({ deleted, undone, redone: positions()["Hero-1"] }).toEqual({
    deleted: ["Card-1"],
    undone: "translate(600px,20px)",
    redone: "translate(610px,20px)",
  });
});

it("undoes on the canvas that's up now what was done on one since taken down", async () => {
  const canvas = await renderEditing();
  await pick("Hero");
  await press("ArrowRight");
  // Saved, as the shell saves a move a moment after it.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 600)));
  await pick("Card");
  await press("Delete");
  await settle();
  await canvas.remount();
  const remounted = positions();
  await pick("Hero");
  await press("z", { ctrlKey: true });
  await settle();
  const restored = positions()["Card-1"];
  await press("z", { ctrlKey: true });
  await settle();
  expect({ remounted, restored, moved: positions()["Hero-1"] }).toEqual({
    remounted: { "Hero-1": "translate(605px,20px)" },
    restored: "translate(10px,20px)",
    moved: "translate(600px,20px)",
  });
});

it("brings every frame back to a canvas emptied of them", async () => {
  await renderEditing();
  await pick("Card");
  await press("a", { ctrlKey: true });
  await press("Delete");
  await settle();
  const emptied = Object.keys(positions());
  await press("z", { ctrlKey: true }, document.body);
  await settle();
  expect({ emptied, back: positions() }).toEqual({
    emptied: [],
    back: { "Card-1": "translate(10px,20px)", "Hero-1": "translate(600px,20px)" },
  });
});

it("leaves Escape to the Inspect tool while it's on", async () => {
  await renderEditing();
  await pick("Card");
  // Off the frame: React Flow has a focused frame's Escape itself.
  await act(async () => (document.activeElement as HTMLElement).blur());
  useCanvasToolStore.setState({ tool: "inspect" });
  try {
    await press("Escape", {}, document.body);
    const inspecting = selected();
    useCanvasToolStore.setState({ tool: "pointer" });
    await press("Escape", {}, document.body);
    expect({ inspecting, after: selected() }).toEqual({ inspecting: ["Card-1"], after: [] });
  } finally {
    useCanvasToolStore.setState({ tool: "pointer" });
  }
});

it("redoes an undone paste as the frames the trash took, and cuts nothing the trash refused", async () => {
  const canvas = await renderEditing();
  await pick("Card");
  await press("a", { ctrlKey: true });
  const data = clipboard();
  await clipboardEvent("copy", data);
  await clipboardEvent("paste", data);
  // The trash takes CardCopy and refuses HeroCopy.
  api.deleteFrames.mockImplementationOnce(async () => {
    files.delete("CardCopy");
    return ok({ deleted: [{ name: "CardCopy", source: "// Card\n" }], failed: ["HeroCopy"] });
  });
  await press("z", { ctrlKey: true });
  await settle();
  await canvas.sync();
  await press("z", { ctrlKey: true, shiftKey: true });
  await settle();
  const redone = api.createFrames.mock.calls.at(-1)![1].map((c: { name: string }) => c.name);

  // And refuses every frame of a cut: nothing to undo, nothing to paste.
  api.deleteFrames.mockImplementationOnce(async (_ws: string, names: string[]) => ok({ deleted: [], failed: names }));
  await press("Escape");
  await pick("Hero");
  const cut = clipboard();
  await clipboardEvent("cut", cut);
  const made = api.createFrames.mock.calls.length;
  await clipboardEvent("paste", cut);
  expect({ redone, pasted: api.createFrames.mock.calls.length - made, frames: Object.keys(positions()).sort() }).toEqual({
    redone: ["CardCopy"],
    pasted: 0,
    frames: ["Card-1", "CardCopy-1", "Hero-1", "HeroCopy-1"],
  });
});

it("selects a duplicate alone, though the key that made it is still down", async () => {
  const canvas = await renderEditing();
  await pick("Card");
  // Cmd, held through Cmd+D, is React Flow's key for adding to a selection.
  await act(async () => canvas.flow.store!.setState({ multiSelectionActive: true }));
  await press("d", { ctrlKey: true });
  await settle();
  expect(selected()).toEqual(["CardCopy-1"]);
});

const keys = (key: string, init: KeyboardEventInit, times: number, target: EventTarget = document.body) =>
  act(async () => {
    for (let i = 0; i < times; i++) {
      target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
    }
  });

it("deletes a frame once, though Delete is pressed again before it's gone", async () => {
  await renderEditing();
  await pick("Card");
  await keys("Delete", {}, 2, document.activeElement!);
  await settle();
  expect(api.deleteFrames.mock.calls.map(([, names]) => names)).toEqual([["Card"]]);
});

it("keeps a cut's frames to paste, though it's cut again before it's gone", async () => {
  await renderEditing();
  await pick("Card");
  const first = clipboard();
  const second = clipboard();
  await act(async () => {
    for (const data of [first, second]) {
      const event = new Event("cut", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: data });
      document.dispatchEvent(event);
    }
  });
  await settle();
  await clipboardEvent("paste", first);
  expect({
    // The second cut was of nothing: the page's own.
    second: second.types,
    deleted: api.deleteFrames.mock.calls.map(([, names]) => names),
    pasted: api.createFrames.mock.calls.map(([, c]) => c.map((x: { name: string }) => x.name)),
  }).toEqual({ second: [], deleted: [["Card"]], pasted: [["Card"]] });
});

it("has a deleted frame back in its place when its file is written again", async () => {
  const canvas = await renderEditing();
  const at = positions()["Card-1"];
  await pick("Card");
  await press("Delete");
  await settle();
  expect(positions()["Card-1"]).toBeUndefined();
  files.set("Card", "// the agent's\n");
  await canvas.sync();
  await settle();
  expect(positions()["Card-1"]).toBe(at);
});

it("leaves a frame its place when an undo that would write over it is refused", async () => {
  const canvas = await renderEditing();
  await pick("Card");
  await press("Delete");
  await settle();
  // The agent writes a Card of its own, and it's put somewhere.
  files.set("Card", "// the agent's\n");
  places.set("Card", { componentName: "Card", x: 900, y: 500, width: 300, height: 200 });
  await canvas.sync();
  await press("z", { ctrlKey: true }, document.body);
  await settle();
  expect({ source: files.get("Card"), at: positions()["Card-1"], saved: places.get("Card")!.x }).toEqual({
    source: "// the agent's\n",
    at: "translate(900px,500px)",
    saved: 900,
  });
});

it("copies the frame, not text left selected elsewhere in the window", async () => {
  await renderEditing();
  await pick("Card");
  // A chat message's text, selected, and still selected at the press on the
  // frame: Chromium keeps it through one. (jsdom drops it on focus, so the
  // press here is only the press.)
  const message = document.body.appendChild(document.createElement("p"));
  message.textContent = "a chat message";
  const range = document.createRange();
  range.selectNodeContents(message);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  const before = document.getSelection()!.toString();
  await act(async () => {
    node("Card").dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  const data = clipboard();
  await clipboardEvent("copy", data);
  expect({ before, after: document.getSelection()!.toString(), copied: data.getData("text/plain") }).toEqual({
    before: "a chat message",
    after: "",
    copied: "Card",
  });
});

it("does nothing while its keys are off (the dashboard is over the canvas)", async () => {
  await renderEditing();
  await pick("Card");
  // The keys and the clipboard follow the dashboard (keys/context).
  const data = clipboard();
  useWorkspaceStore.setState({ dashboardShown: true });
  try {
    await press("Delete");
    await press("d", { ctrlKey: true });
    await clipboardEvent("copy", data);
  } finally {
    useWorkspaceStore.setState({ dashboardShown: false });
  }
  expect({
    deleted: api.deleteFrames.mock.calls.length,
    created: api.createFrames.mock.calls.length,
    copied: data.types,
  }).toEqual({ deleted: 0, created: 0, copied: [] });
});

it("pastes again under a pointer that hasn't moved further on, not on top", async () => {
  await renderEditing();
  await pick("Card");
  const data = clipboard();
  await clipboardEvent("copy", data);
  await act(async () => {
    const move = new Event("pointermove", { bubbles: true });
    Object.assign(move, { clientX: 400, clientY: 300 });
    document.querySelector(".react-flow")!.dispatchEvent(move);
  });
  await clipboardEvent("paste", data);
  await clipboardEvent("paste", data);
  const at = (name: string) => positions()[`${name}-1`]!.match(/-?\d+/g)!.map(Number);
  const [first, second] = [at("CardCopy"), at("CardCopy2")];
  expect([second[0]! - first[0]!, second[1]! - first[1]!]).toEqual([40, 40]);
});

it("undoes a paste one of whose files is gone already, and redoes the rest", async () => {
  const canvas = await renderEditing();
  await pick("Card");
  await press("a", { ctrlKey: true });
  const data = clipboard();
  await clipboardEvent("copy", data);
  await clipboardEvent("paste", data);
  // The agent has deleted HeroCopy since; the canvas hasn't heard.
  api.deleteFrames.mockImplementationOnce(async () => {
    files.delete("CardCopy");
    files.delete("HeroCopy");
    return ok({ deleted: [{ name: "CardCopy", source: "// Card\n" }], failed: [], missing: ["HeroCopy"] });
  });
  await press("z", { ctrlKey: true });
  await settle();
  const undone = Object.keys(positions()).sort();
  await press("z", { ctrlKey: true, shiftKey: true }, document.body);
  await settle();
  await canvas.sync();
  expect({ undone, redone: Object.keys(positions()).sort() }).toEqual({
    undone: ["Card-1", "Hero-1"],
    redone: ["Card-1", "CardCopy-1", "Hero-1"],
  });
});

// The find (⌘F) over the canvas: its field keeps every key it's typed in,
// Tab included, which would otherwise take the focus to its buttons, where
// Delete and Escape are the canvas's.
it("leaves the find's keys to the find: Tab, Delete and Escape", async () => {
  await renderEditing({ withFind: true });
  Element.prototype.scrollIntoView ??= () => {};
  await pick("Card");
  await press("f", { ctrlKey: true, code: "KeyF" });
  const field = document.querySelector<HTMLInputElement>('input[placeholder="Find a component"]')!;
  expect(document.activeElement).toBe(field);

  const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  await act(async () => {
    field.dispatchEvent(tab);
  });
  const buttons = [...field.closest(".w-\\[280px\\]")!.querySelectorAll("button")];
  await press("Delete", {}, field);
  await press("Escape", {}, field);
  await settle();

  expect({
    tabStays: tab.defaultPrevented,
    tabbable: buttons.filter((b) => b.tabIndex >= 0).length,
    deleted: api.deleteFrames.mock.calls.length,
    findOpen: !!document.querySelector('input[placeholder="Find a component"]'),
    selected: selected(),
  }).toEqual({ tabStays: true, tabbable: 0, deleted: 0, findOpen: false, selected: ["Card-1"] });
});
