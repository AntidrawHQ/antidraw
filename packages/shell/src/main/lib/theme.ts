import { app, BrowserWindow, ipcMain, nativeTheme } from "electron";
import fs from "fs";
import path from "path";

// The renderer's theme (renderer/lib/theme.ts), for the one thing main draws:
// a window's background before its page paints. Saved so the next launch
// opens on it. It doesn't set nativeTheme.themeSource: that would change
// prefers-color-scheme for the components on the canvas too.

type ThemeSource = "system" | "light" | "dark";
const SOURCES: ThemeSource[] = ["system", "light", "dark"];

// The body's colours (renderer/theme.css --ad-app).
const BACKGROUND = { dark: "#0a0a0a", light: "#ffffff" } as const;

const file = () => path.join(app.getPath("userData"), "theme.json");

let source: ThemeSource | null = null;

const saved = (): ThemeSource => {
  if (source) return source;
  let read: ThemeSource = "dark";
  try {
    const value = JSON.parse(fs.readFileSync(file(), "utf8"))?.source;
    if (SOURCES.includes(value)) read = value;
  } catch {
    // None saved yet.
  }
  return (source = read);
};

export const windowBackground = () => {
  const s = saved();
  const dark = s === "system" ? nativeTheme.shouldUseDarkColors : s === "dark";
  return BACKGROUND[dark ? "dark" : "light"];
};

const paintWindows = () => {
  for (const win of BrowserWindow.getAllWindows()) win.setBackgroundColor(windowBackground());
};

export const installThemeIpc = () => {
  // The Mac's appearance changed: under "system" the open windows follow it.
  nativeTheme.on("updated", () => {
    if (saved() === "system") paintWindows();
  });
  ipcMain.on("theme:set", (_event, next: unknown) => {
    if (!SOURCES.includes(next as ThemeSource) || next === saved()) return;
    source = next as ThemeSource;
    paintWindows();
    fs.promises.writeFile(file(), JSON.stringify({ source })).catch(() => {});
  });
};
