// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import { focusScrollerOnPress, letGoOfFocus } from "../context";

// A press in a part of the workspace: the scroller under it takes the focus
// for it (so ↑ ↓ Space scroll it), found at the press.

let part: HTMLElement;
const $ = (id: string) => document.getElementById(id)!;

// jsdom lays nothing out: a scroller's content is taller than it by fiat.
const overflowing = (el: HTMLElement, by: number) => {
  Object.defineProperty(el, "clientHeight", { value: 100, configurable: true });
  Object.defineProperty(el, "scrollHeight", { value: 100 + by, configurable: true });
};

beforeEach(() => {
  document.body.innerHTML = `
    <div id="part" data-key-region="side" tabindex="-1">
      <div id="chat" style="overflow-y: auto"><p id="text">Some text</p><button id="row">A chat</button></div>
      <div id="short" style="overflow-y: auto"><p id="shortText">Fits</p></div>
      <div id="plain"><p id="plainText">Not a scroller</p></div>
    </div>`;
  part = $("part");
  overflowing($("chat"), 500);
  overflowing($("short"), 0);
});

const pressOn = (id: string) => {
  const event = new MouseEvent("mousedown", { bubbles: true, composed: true });
  $(id).addEventListener("mousedown", (e) => focusScrollerOnPress(e, part), { once: true });
  $(id).dispatchEvent(event);
};
const focusable = () => ["chat", "short", "plain"].filter((id) => $(id).hasAttribute("tabindex"));

it("lets the scroller under a press on its text take the focus, and nothing else", () => {
  pressOn("text");
  const onText = focusable();
  $("chat").removeAttribute("tabindex");
  pressOn("row");
  pressOn("shortText");
  pressOn("plainText");
  expect({ onText, others: focusable() }).toEqual({ onText: ["chat"], others: [] });
});

it("lets go of the focus for a tool used without a press taking it, but not of a frame's", () => {
  $("row").focus();
  letGoOfFocus();
  const fromButton = document.activeElement === document.body;
  const frame = document.body.appendChild(document.createElement("iframe"));
  frame.focus();
  letGoOfFocus();
  expect({ fromButton, frameKept: document.activeElement === frame }).toEqual({ fromButton: true, frameKept: true });
});
