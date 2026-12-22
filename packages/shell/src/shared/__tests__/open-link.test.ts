import { expect, it } from "vitest";
import { openLink, slugFromOpenLink } from "../open-link";

it("reads back the slug of a link it made", () => {
  for (const slug of ["a", "my-canvas", "paper-shaders-k3x9qa", "9", "a".repeat(63)]) {
    expect(slugFromOpenLink(openLink(slug))).toBe(slug);
  }
  expect(slugFromOpenLink("antidraw://s/my-canvas/")).toBe("my-canvas");
});

it("reads nothing from a link that isn't one of its own", () => {
  for (const link of [
    "",
    "antidraw://s/",
    // The app's own pages and API, which share the scheme.
    "antidraw://app/",
    "antidraw://app/api/workspaces",
    "antidraw://s/My-Canvas",
    "antidraw://s/-canvas",
    "antidraw://s/canvas-",
    "antidraw://s/a/b",
    "antidraw://s/a?x=1",
    "antidraw://s/a#x",
    `antidraw://s/${"a".repeat(64)}`,
    "antidraw://s/..%2Fapp",
    "antidraw://S/a",
    "https://antidraw.com/s/a",
    "antidraw:s/a",
    " antidraw://s/a",
    "antidraw://s/a\n",
  ]) {
    expect(slugFromOpenLink(link), link).toBeNull();
  }
});
