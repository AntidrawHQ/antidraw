// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { letGoOfFocus, letGoOfFocusOutside } from "../context";

// Where the shell lets go of the focus: a tool used without the press taking
// it, and a press on the canvas that keeps it where it was.

const $ = (id: string) => document.getElementById(id)!;

beforeEach(() => {
  document.body.innerHTML = `
    <div id="side"><textarea id="draft"></textarea><button id="row">A chat</button></div>
    <div id="canvas"><div id="pane"></div><input id="find" /></div>
    <div id="portal"><div id="menuItem"></div></div>
    <iframe id="frame"></iframe>`;
});

it("lets go of the focus for a tool used without a press taking it", () => {
  $("row").focus();
  letGoOfFocus();
  expect(document.activeElement).toBe(document.body);
});

it("leaves a frame its focus (its interactive mode)", () => {
  const frame = $("frame");
  frame.focus();
  const blur = vi.spyOn(frame, "blur");
  letGoOfFocus();
  expect({ focused: document.activeElement === frame, blurred: blur.mock.calls.length }).toEqual({ focused: true, blurred: 0 });
});

it("takes the focus from outside the canvas on a press in it, and leaves what's focused in it, or a press outside its DOM", () => {
  const canvas = $("canvas");
  $("draft").focus();
  letGoOfFocusOutside(canvas, $("pane"));
  const fromDraft = document.activeElement === document.body;
  $("find").focus();
  letGoOfFocusOutside(canvas, $("pane"));
  const findKept = document.activeElement === $("find");
  // A portal's press reaches the canvas's React handler, but isn't in it.
  $("draft").focus();
  letGoOfFocusOutside(canvas, $("menuItem"));
  const portalKept = document.activeElement === $("draft");
  expect({ fromDraft, findKept, portalKept }).toEqual({ fromDraft: true, findKept: true, portalKept: true });
});
