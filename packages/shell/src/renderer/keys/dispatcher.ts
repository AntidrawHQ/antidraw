import { detectPlatform, matchesKeyboardEvent, parseHotkey, type HotkeyChord, type ParsedHotkeyChord } from "@tanstack/react-hotkeys";
import { KEYMAP, type Binding, type CommandId, type KeyBinding, type Platform } from "./keymap";
import { readContext, type KeyContext } from "./context";

// The app's keys, in one place. A key goes through the window's keydown
// listeners twice:
//
//   early (capture), before the page's own handlers:
//      1. the open layers, the last opened first: a Design popover, the
//         published viewer's card, each taking its keys while it's up
//      2. for a key pressed on the canvas's frames or in one, the keymap's
//         bindings marked early (the tools' keys, ahead of React Flow's arrows)
//   late (bubble), after them, unless one handled it (a Radix menu's Escape):
//      the rest of the keymap's bindings for the key, in the table's order
//
// In each pass the first that takes the key handles it: the event's default
// is prevented, and a binding's goes no further. A layer or command that returns
// false passes it on. The clipboard events go through the clipboard bindings
// the same way. Every key that something is bound to is logged, with what was
// tried and why each passed (getKeyLog).
//
// What a key is pressed in takes it by handling it (preventDefault), with no
// list of which control uses what: the Design panel's select its arrows, the
// question card its Enter and arrows.

// A command's handler. false: not this time, pass it on.
export type Run<E extends Event = KeyboardEvent> = (event: E) => boolean | void;

// ── Commands ─────────────────────────────────────────────────────────────

// Each command's handlers, the last registered first: two of one command
// mounted at once (a tool's V, from each tool) leave it to the newest.
const commands = new Map<CommandId, Run<Event>[]>();

export const registerCommand = <E extends Event = KeyboardEvent>(id: CommandId, run: Run<E>) => {
  const runs = commands.get(id) ?? [];
  const entry = run as Run<Event>;
  runs.push(entry);
  commands.set(id, runs);
  return () => {
    const i = runs.indexOf(entry);
    if (i >= 0) runs.splice(i, 1);
  };
};

const commandRun = (id: CommandId) => commands.get(id)?.at(-1);

// ── Layers ───────────────────────────────────────────────────────────────

export type LayerOptions = {
  // Also while typing in a text field (a popover's own field).
  whileTyping?: boolean;
};

type Layer = {
  name: string;
  keys: { parsed: ParsedHotkeyChord; run: Run }[];
  options: LayerOptions;
};

const layers: Layer[] = [];

// A layer's keys, by hotkey ("Escape", "Mod+Enter"). Plain strings, not
// TanStack's Hotkey: a record over that union of every key name is costly to
// type-check. They're parsed (and so checked) when the layer opens.
export type LayerKeys = Record<string, Run | undefined>;

// Takes these keys, ahead of every binding, until the returned function is called.
export const pushLayer = (name: string, keys: LayerKeys, options: LayerOptions = {}) => {
  const layer: Layer = {
    name,
    keys: Object.entries(keys).flatMap(([hotkey, run]) =>
      run ? [{ parsed: chord(hotkey), run }] : [],
    ),
    options,
  };
  layers.push(layer);
  return () => {
    const i = layers.indexOf(layer);
    if (i >= 0) layers.splice(i, 1);
  };
};

// ── Matching ─────────────────────────────────────────────────────────────

let platform: Platform = detectPlatform();

// Keys here are single chords ("Mod+Shift+Z"), never sequences.
function chord(hotkey: string) {
  return parseHotkey(hotkey as HotkeyChord, platform);
}

const parsedKeys = new Map<KeyBinding, ParsedHotkeyChord>();
const parsed = (b: KeyBinding) => {
  let p = parsedKeys.get(b);
  if (!p) parsedKeys.set(b, (p = chord(b.key as string)));
  return p;
};

const forKey = (b: Binding, event: KeyboardEvent) =>
  "key" in b && (!b.platforms || b.platforms.includes(platform)) && matchesKeyboardEvent(event, parsed(b), platform);

// ── The log ──────────────────────────────────────────────────────────────

export type Skip =
  | "already handled"
  | "typing"
  | "in a dialog or menu"
  | "the focused control uses it"
  | "from a frame"
  | "when"
  | "not registered"
  | "declined";

export type KeyLogEntry = {
  at: number;
  input: string;
  focus: string;
  context: Pick<KeyContext, "workspaceVisible" | "typing" | "tool" | "fromFrame">;
  tried: { by: string; skipped?: Skip }[];
  handledBy: string | null;
};

const LOG_SIZE = 200;
const log: KeyLogEntry[] = [];
export const getKeyLog = (): readonly KeyLogEntry[] => log;

const describe = (el: Element | null) => {
  if (!el || el === el.ownerDocument.body) return "body";
  const id = el.id ? `#${el.id}` : "";
  const role = el.getAttribute("role");
  const label = el.getAttribute("aria-label");
  return `${el.localName}${id}${role ? `[role=${role}]` : ""}${label ? ` "${label}"` : ""}`;
};

const inputName = (event: Event) => {
  if (!(event instanceof KeyboardEvent)) return event.type;
  const mods = [event.metaKey && "Meta", event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift"].filter(Boolean);
  return [...mods, event.key === " " ? "Space" : event.key].join("+");
};

const entryFor = (event: Event, c: KeyContext): KeyLogEntry => ({
  at: Date.now(),
  input: inputName(event),
  focus: describe(document.activeElement),
  context: { workspaceVisible: c.workspaceVisible, typing: c.typing, tool: c.tool, fromFrame: c.fromFrame },
  tried: [],
  handledBy: null,
});

const record = (entry: KeyLogEntry) => {
  log.push(entry);
  if (log.length > LOG_SIZE) log.shift();
};

// ── Dispatch ─────────────────────────────────────────────────────────────

// Keys pressed in a frame and replayed on the canvas (inspector/bridge).
const fromFrames = new WeakSet<Event>();
export const markFromFrame = (event: Event) => {
  fromFrames.add(event);
};

const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"]);

// Whether a binding can take the key here, or why not.
const skipFor = (b: Binding, c: KeyContext): Skip | null => {
  if (c.fromFrame && !b.fromFrames) return "from a frame";
  if (c.typing && !b.whileTyping) return "typing";
  if (c.inOverlay && !b.whileTyping && !c.modified && !("clipboard" in b)) return "in a dialog or menu";
  if (c.controlOwnsKey) return "the focused control uses it";
  if (b.when && !b.when(c)) return "when";
  if (!commandRun(b.command)) return "not registered";
  return null;
};

// Runs the first binding that takes the event; its command, or null.
const runBindings = (bindings: readonly Binding[], event: Event, c: KeyContext, entry: KeyLogEntry) => {
  for (const b of bindings) {
    const skipped = skipFor(b, c);
    if (skipped) {
      entry.tried.push({ by: b.command, skipped });
      continue;
    }
    if (commandRun(b.command)!(event) === false) {
      entry.tried.push({ by: b.command, skipped: "declined" });
      continue;
    }
    entry.tried.push({ by: b.command });
    return b.command;
  }
  return null;
};

export type Phase = "early" | "late";

// The canvas's frames, where React Flow takes the arrows (moving a focused
// frame) without looking at whether something handled them.
const onFrames = (event: Event, fromFrame: boolean) =>
  fromFrame || (event.target instanceof Element && !!event.target.closest(".react-flow"));

export const dispatchKey = (event: KeyboardEvent, phase: Phase = "late"): string | null => {
  if (event.isComposing || MODIFIERS.has(event.key)) return null;
  const fromFrame = fromFrames.has(event);
  const early = (b: Binding) => !!b.early && onFrames(event, fromFrame);
  const bindings = KEYMAP.filter((b) => early(b) === (phase === "early") && forKey(b, event));
  // Open layers go first, before the page's own handlers (a popover's Escape
  // before the find card's, which leaves a handled Escape alone).
  const open =
    phase === "late"
      ? []
      : layers
          .slice()
          .reverse()
          .flatMap((layer) =>
            layer.keys.filter((k) => matchesKeyboardEvent(event, k.parsed, platform)).map((k) => ({ layer, run: k.run })),
          );
  if (bindings.length === 0 && open.length === 0) return null;

  const c = readContext(event, fromFrame);
  const entry = entryFor(event, c);

  // A key the page handled (a menu's Escape) is the page's.
  if (event.defaultPrevented) {
    for (const x of [...open.map((o) => `layer:${o.layer.name}`), ...bindings.map((b) => b.command)]) {
      entry.tried.push({ by: x, skipped: "already handled" });
    }
    record(entry);
    return null;
  }

  let layer: string | null = null;
  for (const { layer: l, run } of open) {
    const by = `layer:${l.name}`;
    if (c.typing && !l.options.whileTyping) {
      entry.tried.push({ by, skipped: "typing" });
      continue;
    }
    if (run(event) === false) {
      entry.tried.push({ by, skipped: "declined" });
      continue;
    }
    entry.tried.push({ by });
    layer = by;
    break;
  }
  const binding = layer ? null : runBindings(bindings, event, c, entry);

  // A layer's key is handled, and the page sees that (defaultPrevented). A
  // binding's goes no further: React Flow doesn't also move a frame.
  if (layer || binding) event.preventDefault();
  if (binding) event.stopPropagation();
  const handledBy = layer ?? binding;
  entry.handledBy = handledBy;
  record(entry);
  return handledBy;
};

export const dispatchClipboard = (event: ClipboardEvent): string | null => {
  const bindings = KEYMAP.filter((b) => "clipboard" in b && b.clipboard === event.type);
  if (bindings.length === 0) return null;
  const c = readContext(event);
  const entry = entryFor(event, c);
  const handledBy = runBindings(bindings, event, c, entry);
  // The page's own copy would put the selected text over what the command wrote.
  if (handledBy) event.preventDefault();
  entry.handledBy = handledBy;
  record(entry);
  return handledBy;
};

// ── Install ──────────────────────────────────────────────────────────────

const CLIPBOARD = ["copy", "cut", "paste"] as const;

// Once per window, at startup (main.tsx). Returns its removal (tests).
export const installKeys = (win: Window = window) => {
  const doc = win.document;
  const early = (e: KeyboardEvent) => void dispatchKey(e, "early");
  const late = (e: KeyboardEvent) => void dispatchKey(e, "late");
  const onClipboard = (e: ClipboardEvent) => void dispatchClipboard(e);
  win.addEventListener("keydown", early, true);
  win.addEventListener("keydown", late);
  for (const type of CLIPBOARD) doc.addEventListener(type, onClipboard);
  // In development: __keys.log() in the console prints what each key did.
  if (import.meta.env?.DEV) {
    (win as unknown as { __keys: unknown }).__keys = {
      log: (n = 20) =>
        console.table(
          log.slice(-n).map((e) => ({
            input: e.input,
            focus: e.focus,
            handledBy: e.handledBy ?? "—",
            tried: e.tried.map((t) => (t.skipped ? `${t.by} (${t.skipped})` : t.by)).join(", "),
          })),
        ),
      entries: () => log,
    };
  }
  return () => {
    win.removeEventListener("keydown", early, true);
    win.removeEventListener("keydown", late);
    for (const type of CLIPBOARD) doc.removeEventListener(type, onClipboard);
  };
};

export const keyPlatform = () => platform;

// Tests only: a clean slate, and a platform to match as.
export const resetKeys = (as?: Platform) => {
  commands.clear();
  layers.length = 0;
  log.length = 0;
  parsedKeys.clear();
  if (as) platform = as;
};
