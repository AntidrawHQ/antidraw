// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { FeedbackButtonHeadline } from "@/renderer/components/FeedbackButtonHeadline";

// The titlebar's Feedback button and its panel in jsdom: what's sent, what
// the panel shows after, and what closing it keeps.

let root: Root;
let host: HTMLElement;
const onSend = vi.fn<(message: string, email?: string) => Promise<void>>();

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(async () => {
  onSend.mockReset().mockResolvedValue(undefined);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<FeedbackButtonHeadline onSend={onSend} />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const panel = () => host.querySelector('[role="dialog"]');
const trigger = () => host.querySelector<HTMLButtonElement>("button[aria-haspopup]")!;
const field = () => host.querySelector("textarea")!;
const send = () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
// Past the frame focus is moved in.
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 40)));
const click = async (el: HTMLElement) => {
  await act(async () => el.click());
  await settle();
};
const type = (el: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = async (el: HTMLElement, init: KeyboardEventInit) => {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });
  await settle();
};

it("opens onto the field, with nothing to send yet", async () => {
  expect(panel()).toBeNull();
  await click(trigger());
  expect(document.activeElement).toBe(field());
  expect(send().disabled).toBe(true);
  await type(field(), "   ");
  expect(send().disabled).toBe(true);
});

it("sends the trimmed message and email on Enter, then says so", async () => {
  await click(trigger());
  await type(field(), "  More frames  ");
  await type(host.querySelector("input")!, "ada@example.com");
  await press(field(), { key: "Enter", shiftKey: true });
  expect(onSend).not.toHaveBeenCalled();
  await press(field(), { key: "Enter" });
  expect(onSend).toHaveBeenCalledExactlyOnceWith("More frames", "ada@example.com");
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Got it, thank you!");
});

it("leaves the email out when there is none", async () => {
  await click(trigger());
  await type(field(), "Hi");
  await click(send());
  expect(onSend).toHaveBeenCalledExactlyOnceWith("Hi", undefined);
});

it("keeps the message when it didn't send", async () => {
  onSend.mockRejectedValueOnce(new Error("offline"));
  await click(trigger());
  await type(field(), "Hi");
  await click(send());
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  expect(field().value).toBe("Hi");
  expect(send().disabled).toBe(false);
});

it("closes on Escape or a press outside, and keeps the draft", async () => {
  const outer = vi.fn();
  document.addEventListener("keydown", outer);
  await click(trigger());
  await type(field(), "Half a thought");
  await press(field(), { key: "Escape" });
  document.removeEventListener("keydown", outer);
  expect(panel()).toBeNull();
  expect(outer).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(trigger());
  await click(trigger());
  expect(field().value).toBe("Half a thought");
  await act(async () => {
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  expect(panel()).toBeNull();
});

it("keeps the focus in the panel when Send is what sent it", async () => {
  let reject = (_: Error) => {};
  onSend.mockReturnValueOnce(new Promise<void>((_, no) => (reject = no)));
  await click(trigger());
  await type(field(), "Hi");
  send().focus();
  await click(send());
  expect(send().textContent).toBe("Sending…");
  expect(document.activeElement).toBe(field());
  await act(async () => reject(new Error("offline")));
  expect(document.activeElement).toBe(field());
  await press(field(), { key: "Escape" });
  expect(panel()).toBeNull();
});

it("moves the focus to the panel once sent, as soon as the field is gone", async () => {
  await click(trigger());
  await type(field(), "Hi");
  await act(async () => send().click());
  expect(document.activeElement).toBe(panel());
});

it("leaves the focus alone if it left the panel while sending", async () => {
  let resolve = () => {};
  onSend.mockReturnValueOnce(new Promise<void>((yes) => (resolve = yes)));
  const find = document.body.appendChild(document.createElement("input"));
  await click(trigger());
  await type(field(), "Hi");
  await click(send());
  find.focus();
  await act(async () => resolve());
  await settle();
  expect(host.querySelector('[role="status"]')).not.toBeNull();
  expect(document.activeElement).toBe(find);
  find.remove();
});

it("closes on a press whose event is stopped, as React Flow's Shift+press on a frame is", async () => {
  const node = document.body.appendChild(document.createElement("div"));
  node.addEventListener("pointerdown", (e) => e.stopPropagation());
  await click(trigger());
  await act(async () => {
    node.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  expect(panel()).toBeNull();
  node.remove();
});

it("closes on a press into a frame, but not when the app loses the focus", async () => {
  const frame = document.body.appendChild(document.createElement("iframe"));
  await click(trigger());
  await act(async () => {
    window.dispatchEvent(new Event("blur"));
  });
  await settle();
  expect(panel()).not.toBeNull();
  frame.focus();
  await act(async () => {
    window.dispatchEvent(new Event("blur"));
  });
  await settle();
  expect(panel()).toBeNull();
  frame.remove();
});
