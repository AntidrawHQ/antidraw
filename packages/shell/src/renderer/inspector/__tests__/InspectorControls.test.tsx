// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ReactFlowProvider } from "@xyflow/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { ElementInfo } from "@/agent/protocol";
import { InspectorControls } from "../InspectorControls";
import { useInspectorStore } from "../store";
import { useAppKeys } from "@/renderer/keys/__tests__/app-keys";

useAppKeys();

// Which keys the inspector takes while inspecting: those pressed on the
// canvas or with nothing focused, and not those a menu, a dialog or a field
// has, or that a control handled.

const info: ElementInfo = {
  ref: { loc: "src/components/user-components/Card.tsx:4:7", index: 0, path: [0], tag: "h3" },
  callsite: null,
  tag: "h3",
  id: "",
  classes: [],
  text: "Pro plan",
  rect: { x: 0, y: 0, width: 10, height: 10 },
  margin: [0, 0, 0, 0],
  border: [0, 0, 0, 0],
  padding: [0, 0, 0, 0],
};

let root: Root;
let canvas: HTMLElement;
let menu: HTMLElement;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  document.body.innerHTML = `<div class="react-flow"><div class="react-flow__node" tabindex="0"></div><div id="root"></div></div>
    <div role="menu" tabindex="-1"><div role="menuitem" tabindex="-1">Opus</div></div>`;
  canvas = document.querySelector(".react-flow__node")!;
  menu = document.querySelector("[role=menuitem]")!;
  root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(<ReactFlowProvider><InspectorControls /></ReactFlowProvider>));
});

afterEach(() => {
  act(() => root.unmount());
  useInspectorStore.setState({ active: false, selection: null, tags: [] });
});

// Presses a key at a target; says whether the inspector took it and what's left.
const press = async (
  key: string,
  target: Element,
  { handledBy, inspecting = true }: { handledBy?: "a menu"; inspecting?: boolean } = {},
) => {
  useInspectorStore.setState({ active: inspecting, selection: { frame: "Card", info }, tags: [] });
  // As Radix does: on the document, capturing, marking the key handled.
  const layer = (e: KeyboardEvent) => e.preventDefault();
  if (handledBy) document.addEventListener("keydown", layer, true);
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  // Enter tags once the frame has said what it sees (tagSelection).
  await act(async () => void target.dispatchEvent(event));
  document.removeEventListener("keydown", layer, true);
  const s = useInspectorStore.getState();
  const where = target === document.body ? "nothing focused" : target === canvas ? "the canvas" : "a menu";
  const from = inspecting ? "" : ", from not inspecting";
  return `${key} on ${where}${handledBy ? `, handled by ${handledBy}` : ""}${from}: ${
    s.selection ? "selected" : "cleared"
  }, ${s.active ? "inspecting" : "not inspecting"}, ${s.tags.length} tagged`;
};

it("takes keys on the canvas and with nothing focused, and leaves a menu's alone", async () => {
  expect([
    await press("Escape", document.body),
    await press("Escape", canvas),
    await press("Escape", menu),
    await press("Escape", canvas, { handledBy: "a menu" }),
    await press("Enter", canvas),
    await press("Enter", menu),
    await press("i", menu, { inspecting: false }),
    await press("i", document.body, { inspecting: false }),
    await press("i", document.body),
    await press("v", menu),
    await press("v", canvas),
    await press("v", document.body, { inspecting: false }),
  ]).toMatchInlineSnapshot(`
    [
      "Escape on nothing focused: cleared, inspecting, 0 tagged",
      "Escape on the canvas: cleared, inspecting, 0 tagged",
      "Escape on a menu: selected, inspecting, 0 tagged",
      "Escape on the canvas, handled by a menu: selected, inspecting, 0 tagged",
      "Enter on the canvas: selected, inspecting, 1 tagged",
      "Enter on a menu: selected, inspecting, 0 tagged",
      "i on a menu, from not inspecting: selected, not inspecting, 0 tagged",
      "i on nothing focused, from not inspecting: selected, inspecting, 0 tagged",
      "i on nothing focused: selected, inspecting, 0 tagged",
      "v on a menu: selected, inspecting, 0 tagged",
      "v on the canvas: selected, not inspecting, 0 tagged",
      "v on nothing focused, from not inspecting: selected, not inspecting, 0 tagged",
    ]
  `);
});
