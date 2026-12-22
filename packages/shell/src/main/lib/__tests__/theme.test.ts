import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// The open windows' native background, as the theme picked or the Mac's
// appearance changes.

const electron = vi.hoisted(() => ({
  userData: "",
  dark: false,
  onUpdated: () => {},
  setTheme: (_event: unknown, _next: unknown) => {},
  painted: [] as string[],
}));

vi.mock("electron", () => ({
  app: { getPath: () => electron.userData },
  BrowserWindow: { getAllWindows: () => [{ setBackgroundColor: (c: string) => electron.painted.push(c) }] },
  ipcMain: { on: (_channel: string, l: typeof electron.setTheme) => (electron.setTheme = l) },
  nativeTheme: {
    get shouldUseDarkColors() {
      return electron.dark;
    },
    on: (_event: string, l: () => void) => (electron.onUpdated = l),
  },
}));

const DARK = "#0a0a0a";
const LIGHT = "#ffffff";

beforeEach(async () => {
  vi.resetModules();
  electron.userData = fs.mkdtempSync(path.join(os.tmpdir(), "antidraw-theme-"));
  electron.painted = [];
  electron.dark = false;
});

afterEach(() => fs.rmSync(electron.userData, { recursive: true, force: true }));

const launch = async (saved?: string) => {
  if (saved) fs.writeFileSync(path.join(electron.userData, "theme.json"), JSON.stringify({ source: saved }));
  (await import("../theme")).installThemeIpc();
};

const macTurns = (appearance: "light" | "dark") => {
  electron.dark = appearance === "dark";
  electron.onUpdated();
};

it("repaints the open windows as the Mac's appearance changes, under Match system", async () => {
  await launch("system");
  macTurns("dark");
  macTurns("light");
  expect(electron.painted).toEqual([DARK, LIGHT]);
});

it.each([undefined, "dark", "light"])("leaves them when the Mac changes and %s is saved", async (saved) => {
  await launch(saved);
  macTurns("dark");
  expect(electron.painted).toEqual([]);
});

it("repaints them on a pick, once", async () => {
  await launch();
  electron.setTheme(null, "light");
  electron.setTheme(null, "light");
  electron.setTheme(null, "nonsense");
  expect(electron.painted).toEqual([LIGHT]);
});
