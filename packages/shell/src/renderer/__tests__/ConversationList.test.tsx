// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

// The side panel's chat list: its search and its sort, together.

const DAY = 86_400_000;
const chat = (id: string, title: string, activeDaysAgo: number) => ({
  id,
  title,
  summary: null,
  createdAt: new Date(Date.UTC(2026, 0, 1)).toISOString(),
  updatedAt: new Date(Date.UTC(2026, 10, 20) - activeDaysAgo * DAY).toISOString(),
});
const CHATS = [chat("c1", "Zland notes", 0), chat("c2", "Island landing", 1), chat("c3", "Land", 2), chat("c4", "Alpha", 3)];

vi.mock("../lib/claude-code-ops", () => ({
  useWorkspaceConversations: () => ({ data: CHATS }),
  useCreateConversation: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock("../Chat", () => ({ AppChat: () => null }));
vi.mock("../ComponentPanel", () => ({ ComponentPanel: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => act(() => root?.unmount()));
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? "";
// The chats as listed, the lit one starred.
const listed = () =>
  [...document.querySelectorAll("[cmdk-item]")].map(
    (item) => `${item.getAttribute("aria-selected") === "true" ? "* " : ""}${text(item.querySelector("span"))}`,
  );
const click = async (el: Element) => {
  await act(async () => {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"])
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));
    (el as HTMLElement).click();
  });
  await settle();
};
const sortBy = async (name: string) => {
  await click(document.querySelector('[aria-label^="Sort by"]')!);
  await click([...document.querySelectorAll('[role="menuitemradio"]')].find((item) => text(item) === name)!);
};
const search = async (value: string) => {
  const input = document.querySelector("[cmdk-input]") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
};

it("keeps the best matches first, whatever the sort, and lights the first chat of a new order", async () => {
  const { ConversationList } = await import("../SidePanel");
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(<ConversationList onClose={() => {}} />));
  await settle();
  const steps: Record<string, string[]> = { "last active": listed() };
  await search("land");
  steps["“land”"] = listed();
  await sortBy("Name");
  steps["“land”, by name"] = listed();
  await search("");
  steps["by name"] = listed();
  await sortBy("Last active");
  steps["by last active again"] = listed();
  expect(steps).toMatchInlineSnapshot(`
    {
      "by last active again": [
        "* Zland notes",
        "Island landing",
        "Land",
        "Alpha",
      ],
      "by name": [
        "* Alpha",
        "Island landing",
        "Land",
        "Zland notes",
      ],
      "last active": [
        "* Zland notes",
        "Island landing",
        "Land",
        "Alpha",
      ],
      "“land”": [
        "* Land",
        "Island landing",
        "Zland notes",
      ],
      "“land”, by name": [
        "* Land",
        "Island landing",
        "Zland notes",
      ],
    }
  `);
});
