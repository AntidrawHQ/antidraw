// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { err, ok } from "neverthrow";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Page } from "@/main/api";
import { usePagesStore } from "@/renderer/store/pages";
import { useWorkspaceStore } from "@/renderer/store/workspace";

// The pages, and the components on the open one, over main's API in memory.

const main = vi.hoisted(() => ({
  pages: [] as Page[],
  frames: [] as { name: string; page: string }[],
  refuses: null as string | null,
  // Main takes this long to do a change, if set.
  busy: null as Promise<void> | null,
  calls: [] as string[],
}));
const said = vi.hoisted(() => [] as string[]);
vi.mock("sonner", () => ({ toast: Object.assign((m: string) => void said.push(m), { dismiss: () => {} }) }));
vi.mock("@/renderer/lib/analytics", () => ({ track: () => {} }));
vi.mock("@/renderer/lib/api", async (original) => {
  const answer = async <T,>(call: string, change: () => T) => {
    main.calls.push(call);
    await main.busy;
    if (main.refuses) return err({ status: 409, code: "NO", message: main.refuses });
    return ok(change());
  };
  return {
    ...(await original<object>()),
    listPages: async () => ok([...main.pages]),
    listFrames: async () => ok(main.frames.map((f) => ({ ...f, layout: null }))),
    createPage: (_: string) =>
      answer("create", () => {
        const page = { id: `p${main.pages.length + 1}`, name: `Page ${main.pages.length + 1}` };
        main.pages.push(page);
        return page;
      }),
    renamePage: (_: string, id: string, name: string) =>
      answer(`rename ${id} ${name}`, () => (main.pages = main.pages.map((p) => (p.id === id ? { id, name } : p)))),
    movePage: (_: string, id: string, before: string | null) =>
      answer(`move ${id} before ${before}`, () => {
        const page = main.pages.find((p) => p.id === id)!;
        const rest = main.pages.filter((p) => p.id !== id);
        rest.splice(before === null ? rest.length : rest.findIndex((p) => p.id === before), 0, page);
        main.pages = rest;
      }),
    deletePage: (_: string, id: string) =>
      answer(`delete ${id}`, () => (main.pages = main.pages.filter((p) => p.id !== id))),
    moveFramesToPage: (_: string, page: string, names: string[]) =>
      answer(`frames ${names.join()} to ${page}`, () => {
        main.frames = main.frames.map((f) => (names.includes(f.name) ? { ...f, page } : f));
      }),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};
Element.prototype.hasPointerCapture = () => false;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
notifyManager.setScheduler((notify) => notify());

const { PagesPanel } = await import("@/renderer/PagesPanel");

let root: Root;
let ws: string;
let n = 0;
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

beforeEach(async () => {
  main.pages = [
    { id: "p1", name: "Landing" },
    { id: "p2", name: "Settings" },
    { id: "p3", name: "Drafts" },
  ];
  main.frames = [
    { name: "Hero", page: "p1" },
    { name: "Footer", page: "p1" },
    { name: "Billing", page: "p2" },
  ];
  main.refuses = main.busy = null;
  main.calls = [];
  said.length = 0;
  ws = `pages-panel-${n++}`;
  useWorkspaceStore.setState({ activeWorkspaceId: ws, focusComponentName: null });
  document.body.innerHTML = `<div id="root"></div>`;
  root = createRoot(document.getElementById("root")!);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <PagesPanel />
      </QueryClientProvider>,
    ),
  );
  await settle();
});
afterEach(() => act(() => root.unmount()));

const text = (el: Element | null | undefined) => el?.textContent?.trim() ?? "";
const rows = () => [...document.querySelectorAll<HTMLElement>('[role="row"]')];
const row = (id: string) => document.querySelector<HTMLElement>(`[data-page="${id}"]`)!;
const field = () => document.querySelector<HTMLInputElement>('[aria-label="Page name"]');
const labelled = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
// Each page with its count, the open one starred.
const pages = () =>
  rows().map((r) => {
    const [name, count] = [...r.querySelectorAll('[role="gridcell"]')];
    return `${r.getAttribute("aria-current") ? "* " : ""}${name!.querySelector("input")?.value ?? text(name)} ${text(count)}`;
  });
const components = () => [...document.querySelectorAll("[cmdk-item]")].map(text);
const heading = () => text(document.querySelector("[cmdk-root] > div"));

const fire = async (el: Element, ...events: Event[]) => {
  await act(async () => events.forEach((e) => el.dispatchEvent(e)));
  await settle();
};
const click = (el: Element) => fire(el, new MouseEvent("click", { bubbles: true, cancelable: true }));
const key = (el: Element, k: string) => {
  const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
  return fire(el, e).then(() => e);
};
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
};
const rightClick = (el: Element) => fire(el, new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
const menu = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const menuTexts = () => menu().map((i) => `${text(i)}${i.hasAttribute("data-disabled") ? " (off)" : ""}`);
const pick = (label: string) => click(menu().find((i) => text(i) === label)!);

it("lists the pages with how many components each has, and the open one's components", async () => {
  expect({ pages: pages(), heading: heading(), components: components() }).toEqual({
    pages: ["* Landing 2", "Settings 1", "Drafts 0"],
    heading: "On Landing",
    components: ["Hero", "Footer"],
  });
  await click(row("p2"));
  expect({ pages: pages(), heading: heading(), components: components() }).toEqual({
    pages: ["Landing 2", "* Settings 1", "Drafts 0"],
    heading: "On Settings",
    components: ["Billing"],
  });
  await click(row("p3"));
  expect(text(document.querySelector("[cmdk-list]"))).toBe("Nothing on Drafts yet");
});

it("moves through the pages with the arrows, and Enter opens one", async () => {
  row("p1").focus();
  await key(row("p1"), "ArrowDown");
  expect([document.activeElement === row("p2"), pages()[0]]).toEqual([true, "* Landing 2"]);
  await key(row("p2"), "Enter");
  expect(pages()[1]).toBe("* Settings 1");
  // One stop for Tab: the open page.
  expect(rows().map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
});

it("makes a page, opens it, and has its name ready to type over", async () => {
  await click(labelled("New page"));
  const input = field()!;
  expect({ pages: pages(), focused: document.activeElement === input, selected: [input.selectionStart, input.selectionEnd] }).toEqual({
    pages: ["Landing 2", "Settings 1", "Drafts 0", "* Page 4 0"],
    focused: true,
    selected: [0, 6],
  });
  await type(input, "  Icons ");
  await key(input, "Enter");
  expect([field(), pages().at(-1), main.pages.at(-1)!.name]).toEqual([null, "* Icons 0", "Icons"]);
});

it("renames on a double click; Esc, no name, or the same one leave it as it was", async () => {
  const rename = async (value: string, end: (input: HTMLInputElement) => Promise<unknown>) => {
    await fire(row("p2"), new MouseEvent("dblclick", { bubbles: true }));
    const input = field()!;
    await type(input, value);
    await end(input);
    return [field(), pages()[1]];
  };
  const leave = async (input: HTMLInputElement) => {
    await act(async () => input.blur());
    await settle();
  };
  let escaped: KeyboardEvent | undefined;
  expect(await rename("Nope", async (i) => (escaped = await key(i, "Escape")))).toEqual([null, "Settings 1"]);
  // Handled: it doesn't also clear the canvas's selection.
  expect(escaped!.defaultPrevented).toBe(true);
  expect(await rename("   ", leave)).toEqual([null, "Settings 1"]);
  expect(await rename("Settings", leave)).toEqual([null, "Settings 1"]);
  expect(main.calls).toEqual([]);
  expect(await rename("Account", leave)).toEqual([null, "Account 1"]);
  expect(main.calls).toEqual(["rename p2 Account"]);
});

it("keeps the field's focus when its menu's Rename opened it", async () => {
  await rightClick(row("p2"));
  await pick("Rename");
  expect([menu().length, document.activeElement === field(), field()!.value]).toEqual([0, true, "Settings"]);
});

it("deletes only an empty page that isn't the only one, and opens the one above it", async () => {
  await rightClick(row("p1"));
  expect(menuTexts()).toEqual(["Rename", "DeleteHas components (off)"]);
  await key(menu()[0]!, "Escape");

  await click(row("p3"));
  await rightClick(row("p3"));
  await pick("Delete");
  expect(pages()).toEqual(["Landing 2", "* Settings 1"]);

  main.frames = [];
  main.pages = [{ id: "p1", name: "Landing" }];
  act(() => root.unmount());
  root = createRoot(document.getElementById("root")!);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <PagesPanel />
      </QueryClientProvider>,
    ),
  );
  await settle();
  await rightClick(row("p1"));
  expect(menuTexts()).toEqual(["Rename", "DeleteOnly page (off)"]);
});

it("opens the page above a deleted one that has others on both sides", async () => {
  await drag("p3", 30);
  await click(row("p3"));
  expect(pages()).toEqual(["Landing 2", "* Drafts 0", "Settings 1"]);
  await rightClick(row("p3"));
  await pick("Delete");
  expect(pages()).toEqual(["* Landing 2", "Settings 1"]);
});

it("leaves the open page open when another is deleted, and opens the one below when it was the first", async () => {
  await rightClick(row("p3"));
  await pick("Delete");
  expect(pages()).toEqual(["* Landing 2", "Settings 1"]);

  for (const name of ["Hero", "Footer"]) {
    await rightClick([...document.querySelectorAll("[cmdk-item]")].find((i) => text(i) === name)!);
    await pick("Move to Settings");
  }
  await rightClick(row("p1"));
  await pick("Delete");
  expect([pages(), usePagesStore.getState().picked[ws]]).toEqual([["* Settings 3"], "p2"]);
});

it("says why main refused, and shows the list as main has it", async () => {
  main.refuses = "Move or delete the page's frames first";
  await rightClick(row("p3"));
  await pick("Delete");
  expect([said, pages().length]).toEqual([["Move or delete the page's frames first"], 3]);
  said.length = 0;
  main.refuses = "Failed to rename the page";
  await fire(row("p2"), new MouseEvent("dblclick", { bubbles: true }));
  await type(field()!, "Account");
  await key(field()!, "Enter");
  expect([said, pages()[1]]).toEqual([["Failed to rename the page"], "Settings 1"]);
});

// Rows 28px tall, one under the other: a drag of one to a height.
const drag = async (id: string, y: number, end: "drop" | "leave" = "drop") => {
  rows().forEach((r, i) => (r.getBoundingClientRect = () => ({ top: i * 28, height: 28 }) as DOMRect));
  const data = { effectAllowed: "", setData() {} };
  const at = (name: string, extra: object = {}) =>
    Object.assign(new MouseEvent(name, { bubbles: true, cancelable: true, clientY: y, ...extra }), { dataTransfer: data });
  await fire(row(id), at("dragstart"));
  await fire(row("p2"), at("dragover"));
  const line = document.querySelector("[data-line]");
  const shown = line ? `${line.getAttribute("data-line")} ${(line.parentElement as HTMLElement).dataset.page}` : null;
  if (end === "leave") await fire(document.querySelector('[aria-label="Pages"]')!, at("dragleave", { relatedTarget: document.body }));
  else await fire(row("p2"), at("drop"));
  await fire(row(id), at("dragend"));
  return { shown, order: rows().map((r) => r.dataset.page), line: document.querySelector("[data-line]") };
};

it("puts a page where it's dragged, with a line there meanwhile", async () => {
  expect(await drag("p3", 5)).toEqual({ shown: "above p1", order: ["p3", "p1", "p2"], line: null });
  expect(await drag("p3", 500)).toEqual({ shown: "below p2", order: ["p1", "p2", "p3"], line: null });
  expect(main.calls).toEqual(["move p3 before p1", "move p3 before null"]);
  // Where it is already, above or below itself, and off the list: nothing.
  expect(await drag("p2", 30)).toEqual({ shown: null, order: ["p1", "p2", "p3"], line: null });
  expect(await drag("p2", 60)).toEqual({ shown: null, order: ["p1", "p2", "p3"], line: null });
  expect(await drag("p1", 500, "leave")).toEqual({ shown: "below p3", order: ["p1", "p2", "p3"], line: null });
  expect(main.calls).toHaveLength(2);
});

it("shows a new name and a new place before main has answered, and a page as gone only once it has", async () => {
  let answer = () => {};
  main.busy = new Promise((resolve) => (answer = resolve));
  await fire(row("p2"), new MouseEvent("dblclick", { bubbles: true }));
  await type(field()!, "Account");
  await key(field()!, "Enter");
  await drag("p3", 5);
  await rightClick(row("p3"));
  await pick("Delete");
  // One at a time: the others wait for the first.
  expect([pages(), main.calls]).toEqual([["Drafts 0", "* Landing 2", "Account 1"], ["rename p2 Account"]]);
  answer();
  await settle();
  expect([pages(), main.calls.slice(1)]).toEqual([["* Landing 2", "Account 1"], ["move p3 before p1", "delete p3"]]);
});

it("finds a component on the open page, and goes to it", async () => {
  await click(labelled("Search components"));
  const input = document.querySelector<HTMLInputElement>("[cmdk-input]")!;
  expect([document.activeElement === input, input.placeholder]).toEqual([true, "Search Landing..."]);
  await type(input, "foo");
  expect(components()).toEqual(["Footer"]);
  await key(input, "Enter");
  const { focusComponentName, focusJump } = useWorkspaceStore.getState();
  expect([focusComponentName, focusJump]).toEqual(["Footer", true]);
  await type(input, "billing");
  expect(text(document.querySelector("[cmdk-list]"))).toBe("No matching components");
  const escape = await key(input, "Escape");
  expect([escape.defaultPrevented, heading(), components()]).toEqual([true, "On Landing", ["Hero", "Footer"]]);
});

it("moves a component to another page from its menu, and doesn't go to it", async () => {
  const item = [...document.querySelectorAll("[cmdk-item]")][0]!;
  await rightClick(item);
  expect(menuTexts()).toEqual(["Move to Settings", "Move to Drafts"]);
  await pick("Move to Drafts");
  expect({ pages: pages(), components: components(), went: useWorkspaceStore.getState().focusComponentName }).toEqual({
    pages: ["* Landing 1", "Settings 1", "Drafts 1"],
    components: ["Footer"],
    went: null,
  });
});

it("starts afresh in another workspace", async () => {
  // Read already, so its list is there as soon as it's opened.
  for (const activeWorkspaceId of [`${ws}-other`, ws]) {
    await act(async () => useWorkspaceStore.setState({ activeWorkspaceId }));
    await settle();
  }
  await click(labelled("Search components"));
  await fire(row("p2"), new MouseEvent("dblclick", { bubbles: true }));
  await act(async () => useWorkspaceStore.setState({ activeWorkspaceId: `${ws}-other` }));
  await settle();
  expect([field(), document.querySelector("[cmdk-input]"), pages()[0]]).toEqual([null, null, "* Landing 2"]);
});
