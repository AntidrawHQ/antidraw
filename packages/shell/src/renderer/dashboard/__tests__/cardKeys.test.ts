// @vitest-environment jsdom
import type { KeyboardEvent } from "react";
import { expect, it } from "vitest";
import { cardKeys } from "../LocalList";

// The cards' keys in a grid `across` wide, laid out as a browser would: jsdom
// has no layout, so each card's top is its row's.
const grid = (count: number, across: number) => {
  const list = document.createElement("div");
  for (let i = 0; i < count; i++) {
    const card = list.appendChild(document.createElement("div"));
    card.setAttribute("role", "row");
    card.tabIndex = i === 0 ? 0 : -1;
    card.textContent = String(i);
    Object.defineProperty(card, "offsetTop", { value: Math.floor(i / across) * 100 });
  }
  document.body.replaceChildren(list);
  return list;
};
// Where `key` from card `from` goes.
const press = (list: HTMLElement, from: number, key: string) => {
  const card = list.children[from] as HTMLElement;
  card.focus();
  cardKeys({ key, currentTarget: list, target: card, preventDefault: () => {} } as unknown as KeyboardEvent<HTMLElement>);
  return Number(document.activeElement?.textContent);
};

it("goes up and down the cards' rows, to the short last row's last card from above it, and nowhere past either end", () => {
  // Five across three: [0 1 2] [3 4].
  const five = grid(5, 3);
  const short = { "↓ 0": press(five, 0, "ArrowDown"), "↓ 2": press(five, 2, "ArrowDown"), "↓ 3": press(five, 3, "ArrowDown"), "↑ 4": press(five, 4, "ArrowUp"), "↑ 1": press(five, 1, "ArrowUp") };
  // Six across three: [0 1 2] [3 4 5].
  const six = grid(6, 3);
  const full = { "↓ 3": press(six, 3, "ArrowDown"), "↓ 4": press(six, 4, "ArrowDown"), "↓ 1": press(six, 1, "ArrowDown") };
  expect({ short, full }).toEqual({
    short: { "↓ 0": 3, "↓ 2": 4, "↓ 3": 3, "↑ 4": 1, "↑ 1": 1 },
    full: { "↓ 3": 3, "↓ 4": 4, "↓ 1": 4 },
  });
});
