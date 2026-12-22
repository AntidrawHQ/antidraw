// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// The theme on <html> at the first paint (index.html's script) and once the
// app runs (applyTheme): the same, whatever is saved.

const html = fs.readFileSync(path.resolve(__dirname, "../../index.html"), "utf8");
const headScript = html.match(/<script>([\s\S]*?)<\/script>/)![1]!;

const shown = () => {
  const root = document.documentElement;
  return `${root.dataset.theme}${root.classList.contains("dark") ? " .dark" : ""}`;
};

// <html> as index.html has it, before any script.
const reset = () => {
  document.documentElement.dataset.theme = "dark";
  document.documentElement.className = "dark";
};

const macIs = (appearance: "light" | "dark") => {
  vi.stubGlobal("matchMedia", () => ({ matches: appearance === "dark", addEventListener: () => {} }));
};

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  reset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const firstPaint = () => {
  reset();
  new Function(headScript)();
  return shown();
};

const running = async () => {
  reset();
  (await import("../theme")).applyTheme();
  return shown();
};

it.each([
  { saved: null, mac: "light", theme: "dark .dark" },
  { saved: "nonsense", mac: "light", theme: "dark .dark" },
  { saved: "dark", mac: "light", theme: "dark .dark" },
  { saved: "light", mac: "dark", theme: "light" },
  { saved: "system", mac: "light", theme: "light" },
  { saved: "system", mac: "dark", theme: "dark .dark" },
] as const)("saved $saved on a $mac Mac is $theme from the first paint", async ({ saved, mac, theme }) => {
  macIs(mac);
  if (saved) localStorage.setItem("antidraw.theme", saved);
  expect({ firstPaint: firstPaint(), running: await running() }).toEqual({ firstPaint: theme, running: theme });
});

it("is dark where storage can't be read", async () => {
  macIs("light");
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("denied");
  });
  expect({ firstPaint: firstPaint(), running: await running() }).toEqual({
    firstPaint: "dark .dark",
    running: "dark .dark",
  });
});

it("runs the head script ahead of the app's module, and not as one", () => {
  expect(html.indexOf("<script>")).toBeGreaterThan(-1);
  expect(html.indexOf("<script>")).toBeLessThan(html.indexOf("</head>"));
  expect(html.indexOf("<script>")).toBeLessThan(html.indexOf('type="module"'));
});
