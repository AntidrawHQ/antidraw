import type { Hotkey } from "@tanstack/react-hotkeys";
import type { KeyContext } from "./context";

// Every app shortcut, in one table: which key runs which command, and when.
//
// A command is registered by whatever owns it (./dispatcher's
// registerCommand, or ./react's useCommand from a component): a binding whose
// command no one has registered right now does nothing. The keys a control
// uses itself (Enter in the chat's input, the arrows in a Design field) stay
// that control's own onKeyDown, and aren't here.

export const COMMANDS = {
  "panels.toggleSide": { label: "Show or hide the side panel", group: "Panels" },
  "panels.toggleRight": { label: "Show or hide the right panel", group: "Panels" },
  "panels.toggleAll": { label: "Show or hide the UI around the canvas", group: "Panels" },

  "dashboard.find": { label: "Search the dashboard", group: "Dashboard" },
  "canvas.find": { label: "Find a component on the canvas", group: "Canvas" },

  "tool.inspect": { label: "Inspect", group: "Tools" },
  "tool.comment": { label: "Comment", group: "Tools" },
  "tool.pointer": { label: "Back to the pointer", group: "Tools" },
  "inspect.tag": { label: "Tag the picked element for the chat", group: "Tools" },
  "inspect.parent": { label: "Pick the parent", group: "Tools" },
  "inspect.child": { label: "Pick the first child", group: "Tools" },
  "inspect.previous": { label: "Pick the previous sibling", group: "Tools" },
  "inspect.next": { label: "Pick the next sibling", group: "Tools" },
  "inspect.escape": { label: "Clear the pick, then stop inspecting", group: "Tools" },
  "comment.escape": { label: "Close the comment, then stop commenting", group: "Tools" },

  "canvas.copy": { label: "Copy", group: "Canvas" },
  "canvas.cut": { label: "Cut", group: "Canvas" },
  "canvas.paste": { label: "Paste", group: "Canvas" },
  "canvas.duplicate": { label: "Duplicate", group: "Canvas" },
  "canvas.delete": { label: "Delete", group: "Canvas" },
  "canvas.undo": { label: "Undo", group: "Canvas" },
  "canvas.redo": { label: "Redo", group: "Canvas" },
  "canvas.selectAll": { label: "Select all", group: "Canvas" },
  "canvas.deselect": { label: "Clear the selection", group: "Canvas" },
  "canvas.next": { label: "Select the next frame", group: "Canvas" },
  "canvas.previous": { label: "Select the previous frame", group: "Canvas" },
} as const satisfies Record<string, { label: string; group: string }>;

export type CommandId = keyof typeof COMMANDS;

export type Platform = "mac" | "windows" | "linux";

type BindingBase = {
  command: CommandId;
  // Context the binding needs (./context). Left out: always.
  when?: (c: KeyContext) => boolean;
  // Also while typing in a text field, or in a dialog or menu: a key that means
  // nothing to them (Mod+B). Off by default: the field or the menu keeps its keys.
  whileTyping?: boolean;
  // Also for a key pressed in a frame while a tool is on (bridge forwards it).
  fromFrames?: boolean;
  // Pressed on the canvas's frames (or in one), before the page's own
  // handlers: React Flow moves a focused frame with the arrows, whatever
  // handled them. Anywhere else, and left out: after the page's handlers,
  // and only if none of them handled the key (a Radix menu's Escape, the
  // Design panel's select stepping with the arrows).
  early?: boolean;
};

export type KeyBinding = BindingBase & {
  key: Hotkey;
  // Only on these platforms. Left out: all.
  platforms?: readonly Platform[];
};

// Copy, cut and paste come as the page's clipboard events, not keys: the
// window's Edit menu sends them too, and only the event can carry the frames'
// own clipboard type. `shows` is the key a menu shows for it.
export type ClipboardBinding = BindingBase & {
  clipboard: "copy" | "cut" | "paste";
  shows: Hotkey;
};

export type Binding = KeyBinding | ClipboardBinding;

const workspace = (c: KeyContext) => c.workspaceVisible;
const dashboard = (c: KeyContext) => c.screen === "dashboard";
const using = (tool: KeyContext["tool"]) => (c: KeyContext) => c.workspaceVisible && c.tool === tool;

// In order: for a key more than one binding has (Escape), the first whose
// `when` holds and whose command takes it handles it. Open layers
// (./dispatcher's pushLayer: a Design popover, the published viewer's card) come before all of these.
export const KEYMAP: readonly Binding[] = [
  // Panels: anywhere in the workspace, typing or not (nothing types with Mod+B).
  { key: "Mod+B", command: "panels.toggleSide", when: workspace, whileTyping: true },
  { key: "Mod+Alt+B", command: "panels.toggleRight", when: workspace, whileTyping: true },
  // By the key, not the character: on some layouts \ is typed with AltGr.
  { key: "Mod+[Backslash]", command: "panels.toggleAll", when: workspace, whileTyping: true },

  // Find: the dashboard's search while it's up, or else the canvas's. Typing too.
  { key: "Mod+F", command: "dashboard.find", when: dashboard, whileTyping: true },
  { key: "Mod+F", command: "canvas.find", when: workspace, whileTyping: true },

  // Tools, one at a time. Their keys also come from inside the frames while
  // one is on, and go ahead of React Flow's (early).
  { key: "I", command: "tool.inspect", when: workspace, fromFrames: true, early: true },
  { key: "C", command: "tool.comment", when: workspace, fromFrames: true, early: true },
  { key: "V", command: "tool.pointer", when: (c) => c.workspaceVisible && c.tool !== "pointer", fromFrames: true, early: true },
  { key: "Enter", command: "inspect.tag", when: using("inspect"), fromFrames: true, early: true },
  { key: "ArrowUp", command: "inspect.parent", when: using("inspect"), fromFrames: true, early: true },
  { key: "ArrowDown", command: "inspect.child", when: using("inspect"), fromFrames: true, early: true },
  { key: "ArrowLeft", command: "inspect.previous", when: using("inspect"), fromFrames: true, early: true },
  { key: "ArrowRight", command: "inspect.next", when: using("inspect"), fromFrames: true, early: true },
  // With Shift held too, as on main.
  { key: "Shift+Enter", command: "inspect.tag", when: using("inspect"), fromFrames: true, early: true },
  { key: "Shift+ArrowUp", command: "inspect.parent", when: using("inspect"), fromFrames: true, early: true },
  { key: "Shift+ArrowDown", command: "inspect.child", when: using("inspect"), fromFrames: true, early: true },
  { key: "Shift+ArrowLeft", command: "inspect.previous", when: using("inspect"), fromFrames: true, early: true },
  { key: "Shift+ArrowRight", command: "inspect.next", when: using("inspect"), fromFrames: true, early: true },

  // Escape, after any open layer: the tool on, or with none, the canvas's selection.
  { key: "Escape", command: "comment.escape", when: using("comment"), fromFrames: true },
  { key: "Shift+Escape", command: "comment.escape", when: using("comment"), fromFrames: true },
  { key: "Escape", command: "inspect.escape", when: using("inspect"), fromFrames: true },
  { key: "Shift+Escape", command: "inspect.escape", when: using("inspect"), fromFrames: true },
  { key: "Escape", command: "canvas.deselect", when: using("pointer") },

  // The frames on the canvas.
  { clipboard: "copy", shows: "Mod+C", command: "canvas.copy", when: (c) => c.workspaceVisible && !c.textSelected },
  { clipboard: "cut", shows: "Mod+X", command: "canvas.cut", when: (c) => c.workspaceVisible && !c.textSelected },
  { clipboard: "paste", shows: "Mod+V", command: "canvas.paste", when: workspace },
  { key: "Mod+D", command: "canvas.duplicate", when: workspace },
  { key: "Backspace", command: "canvas.delete", when: workspace },
  { key: "Delete", command: "canvas.delete", when: workspace },
  { key: "Mod+Z", command: "canvas.undo", when: workspace },
  { key: "Mod+Shift+Z", command: "canvas.redo", when: workspace },
  { key: "Mod+Y", command: "canvas.redo", when: workspace, platforms: ["windows", "linux"] },
  { key: "Mod+A", command: "canvas.selectAll", when: workspace },
  { key: "Tab", command: "canvas.next", when: workspace },
  { key: "Shift+Tab", command: "canvas.previous", when: workspace },
];
