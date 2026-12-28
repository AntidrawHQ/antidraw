// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { pagesQuery } from "@/renderer/lib/page-ops";
import { usePagesStore } from "@/renderer/store/pages";
import { useWorkspaceStore } from "@/renderer/store/workspace";
import { TagChips } from "../TagChips";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
notifyManager.setScheduler((notify) => notify());

it("the composer names the open page, once there's more than one", () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const pages = (...names: string[]) =>
    act(() => void queryClient.setQueryData(pagesQuery("w").queryKey, names.map((name, i) => ({ id: `p${i + 1}`, name }))));
  pages("Page 1");
  useWorkspaceStore.setState({ activeWorkspaceId: "w" });
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  act(() => root.render(<QueryClientProvider client={queryClient}><TagChips /></QueryClientProvider>));
  expect(box.innerHTML).toBe("");
  pages("Landing", "Checkout");
  expect(box.textContent).toBe("Landing");
  act(() => usePagesStore.getState().openPage("w", "p2"));
  expect(box.textContent).toBe("Checkout");
  pages("Landing", "Pay");
  expect(box.textContent).toBe("Pay");
  // The open one is deleted, with another left beside the first.
  act(() => usePagesStore.getState().openPage("w", "gone"));
  expect(box.textContent).toBe("Landing");
  act(() => root.unmount());
});
