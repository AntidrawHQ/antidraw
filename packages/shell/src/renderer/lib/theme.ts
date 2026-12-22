import { useSyncExternalStore } from "react";

// The app's theme: Antidraw Light, dark (as it shipped), or the Mac's.
// Kept in localStorage so it's known before the first paint (a script in
// index.html reads it there, by the same rules as here; applyTheme takes over
// from main.tsx), and shared by every window of the app, which all load from
// antidraw://app. Its colours are theme.css's tokens,
// switched by data-theme on <html>; the .dark class is kept in step for the
// shadcn components (components/ui).

export type ThemeSource = "system" | "light" | "dark";
export type Theme = "light" | "dark";

const KEY = "antidraw.theme";
const SOURCES: ThemeSource[] = ["system", "light", "dark"];
const media = () => window.matchMedia("(prefers-color-scheme: dark)");

const readSource = (): ThemeSource => {
  try {
    const v = localStorage.getItem(KEY);
    return SOURCES.includes(v as ThemeSource) ? (v as ThemeSource) : "dark";
  } catch {
    return "dark";
  }
};

const resolve = (source: ThemeSource): Theme =>
  source === "system" ? (media().matches ? "dark" : "light") : source;

let source: ThemeSource = "dark";
let theme: Theme = "dark";
const listeners = new Set<() => void>();

const apply = () => {
  theme = resolve(source);
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  // For main: the windows' background before a page paints (main/lib/theme.ts).
  // Not on the share page (packages/share-page), which renders the canvas
  // without the app's preload or its typings.
  (window as { electronAPI?: { setThemeSource?: (s: ThemeSource) => void } }).electronAPI?.setThemeSource?.(source);
  listeners.forEach((l) => l());
};

let installed = false;

// Once, before React renders: the saved theme, and following the Mac's while
// it's "system", and another window's change.
export const applyTheme = () => {
  if (installed) return;
  installed = true;
  source = readSource();
  apply();
  media().addEventListener("change", () => source === "system" && apply());
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    source = readSource();
    apply();
  });
};

export const setThemeSource = (next: ThemeSource) => {
  source = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Private storage off: it holds for this window only.
  }
  apply();
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// The theme showing, for what takes one as a prop (sonner, the code
// highlighter).
export const useTheme = (): Theme => useSyncExternalStore(subscribe, () => theme);

export const useThemeSource = (): ThemeSource => useSyncExternalStore(subscribe, () => source);
