import { beforeEach, expect, it, vi } from "vitest";

// The canvas's tool: one field, so one tool at a time; leaving Comment closes
// what it had open, and picking a tool opens its section of the right panel.

const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@/renderer/lib/analytics", () => analytics);

const { getCanvasTool, leaveCanvasTool, pickCanvasTool, setCanvasTool, useCanvasToolStore } = await import("../canvas-tool");
const { useCommentStore } = await import("@/renderer/comments/store");
const { useDesignStore } = await import("@/renderer/design/store");

beforeEach(() => {
  useCanvasToolStore.setState({ tool: "pointer" });
  useCommentStore.setState({ box: null, opened: null, lit: null });
  analytics.track.mockClear();
});

it("leaving Comment closes the box and the comment it had open, and other switches leave them be", () => {
  setCanvasTool("comment");
  useCommentStore.setState({ box: { frame: "Card", pos: { x: 1, y: 2 }, element: null }, opened: { id: 7, edit: false }, lit: 7 });
  setCanvasTool("comment");
  const whileOn = { ...useCommentStore.getState() };
  setCanvasTool("inspect");
  const after = useCommentStore.getState();
  expect({
    whileOn: { box: !!whileOn.box, opened: whileOn.opened?.id, lit: whileOn.lit },
    after: { box: after.box, opened: after.opened, lit: after.lit },
  }).toEqual({ whileOn: { box: true, opened: 7, lit: 7 }, after: { box: null, opened: null, lit: null } });
});

it("opens the right panel's section for the tool picked", () => {
  useDesignStore.setState({ tab: "code" });
  setCanvasTool("inspect");
  const inspect = useDesignStore.getState().tab;
  setCanvasTool("comment");
  const comment = useDesignStore.getState().tab;
  useDesignStore.setState({ tab: "code" });
  setCanvasTool("pointer");
  expect([inspect, comment, useDesignStore.getState().tab]).toEqual(["design", "comments", "code"]);
});

it("goes back to the pointer when a tool's controls leave, only if it was that tool's turn", () => {
  setCanvasTool("comment");
  leaveCanvasTool("inspect");
  const otherLeft = getCanvasTool();
  leaveCanvasTool("comment");
  expect([otherLeft, getCanvasTool()]).toEqual(["comment", "pointer"]);
});

it("counts a pick only when it changes the tool", () => {
  pickCanvasTool("inspect", "shortcut");
  pickCanvasTool("inspect", "click");
  pickCanvasTool("pointer", "click");
  expect(analytics.track.mock.calls).toEqual([
    ["canvas_tool_selected", { tool: "inspect", via: "shortcut" }],
    ["canvas_tool_selected", { tool: "pointer", via: "click" }],
  ]);
});
