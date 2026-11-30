// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { pressTakesFocus } from "../react";

// The canvas's root lets go of the chat's focus on a press, also one React
// Flow cancels (Shift+click on a frame): Chromium then sends the pointerdown
// alone, with no mousedown, and moves no focus.

it("takes the focus from the chat on a press in the canvas that's cancelled, as React Flow's Shift+click is", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  document.body.innerHTML = `<textarea id="draft"></textarea><div id="root"></div>`;
  const root = createRoot(document.getElementById("root")!);
  await act(async () =>
    root.render(
      <div {...pressTakesFocus}>
        <div id="frame" onPointerDownCapture={(e) => (e.preventDefault(), e.stopPropagation())} />
      </div>,
    ),
  );
  (document.getElementById("draft") as HTMLTextAreaElement).focus();
  document.getElementById("frame")!.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(document.body);
  act(() => root.unmount());
});
