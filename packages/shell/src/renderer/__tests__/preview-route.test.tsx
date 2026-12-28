// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

// The tree holds the main window's pages too, which read media queries as they load.
window.matchMedia ??= (() => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
})) as unknown as typeof window.matchMedia;
// Main's news, open or closed: no app to hear it from here.
const streams = vi.hoisted(() => ({ open: 0 }));
vi.mock("@/renderer/lib/api", async (original) => ({
  ...(await original<typeof import("@/renderer/lib/api")>()),
  watchAppEvents: () => {
    streams.open++;
    return () => void streams.open--;
  },
}));
const { routeTree } = await import("../routeTree.gen");

// A frame's own window is the app's /preview route: the frame its `url`
// names, under its own titlebar, without the main window's chrome. Only a
// dev server's preview page.

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

const open = async (href: string) => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  document.body.innerHTML = `<div id="root"></div>`;
  const queryClient = new QueryClient();
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [href] }),
    context: { queryClient },
  });
  await router.load();
  root = createRoot(document.getElementById("root")!);
  await act(async () =>
    root!.render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  );
  return Object.assign(document.body, { router });
};

const preview = "https://localhost:5300/preview?componentName=Card";

it("shows the frame its url names, without the main window's chrome", async () => {
  const page = await open(`/preview?${new URLSearchParams({ url: preview })}`);
  expect(page.querySelector("iframe")?.getAttribute("src")).toBe(preview);
  expect(page.querySelector('[aria-label="Notifications"]')).toBeNull();
});

it("frames nothing but a dev server's preview page", async () => {
  for (const url of ["https://example.com/preview", "http://localhost:5300/preview", "javascript:alert(1)", ""]) {
    const page = await open(`/preview?${new URLSearchParams({ url })}`);
    expect([url, page.querySelector("iframe"), page.textContent]).toEqual([url, null, "Nothing to preview here."]);
    act(() => root?.unmount());
    root = null;
  }
});

it("sends a path no page has back to the app, not to a bare Not Found", async () => {
  const page = await open("/user-content-fn-1");
  expect(page.router.state.location.pathname).not.toBe("/user-content-fn-1");
  expect(page.textContent).not.toContain("Not Found");
});

it("hears main's news over one stream, as the main window does", async () => {
  // The main window's chrome subscribes to things of Electron's.
  vi.stubGlobal("electronAPI", new Proxy({}, { get: () => () => () => {} }));
  for (const href of [`/preview?${new URLSearchParams({ url: preview })}`, "/login"]) {
    await open(href);
    expect([href, streams.open]).toEqual([href, 1]);
    act(() => root?.unmount());
    root = null;
    expect(streams.open).toBe(0);
  }
  vi.unstubAllGlobals();
});
