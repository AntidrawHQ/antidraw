// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { SignInPanel, type SignInState } from "../SignInPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const root = createRoot(document.body.appendChild(document.createElement("div")));
afterEach(() => act(() => root.render(null)));
const show = (state: SignInState, linked = false) =>
  act(() => root.render(<SignInPanel state={state} linked={linked} onSignIn={() => {}} onCancel={() => {}} />));
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
const focused = () => document.activeElement?.textContent ?? null;

it("keeps keyboard focus on its button when Cancel goes: cancelled, or failed", () => {
  const steps: Record<string, string | null> = {};
  show("waiting");
  button("Cancel").focus();
  show("signedOut");
  steps["cancelled"] = focused();

  show("waiting");
  button("Cancel").focus();
  show("error");
  steps["failed"] = focused();

  // Not when focus is elsewhere: it's not the panel's to take.
  const outside = document.body.appendChild(document.createElement("input"));
  outside.focus();
  show("waiting");
  show("signedOut");
  steps["focus elsewhere"] = document.activeElement === outside ? "elsewhere" : focused();
  outside.remove();

  expect(steps).toEqual({ cancelled: "Sign in with Google", failed: "Try again", "focus elsewhere": "elsewhere" });
});

it("doesn't take focus as it's shown", () => {
  show("signedOut");
  expect(document.activeElement).toBe(document.body);
});
