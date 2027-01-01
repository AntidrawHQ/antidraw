import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// Rules of the themes' CSS that only show in a browser, which no test here
// has: held to what's written.

const css = (file: string) =>
  fs.readFileSync(path.resolve(__dirname, "..", file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

it("keeps the app's color-scheme off the user's frames", () => {
  expect(css("theme.css")).toMatch(/(^|\n)iframe\s*{\s*color-scheme:\s*normal;\s*}/);
});

it("clears each light shimmer's gradient under reduced motion, where its text isn't clipped to it", () => {
  const index = css("index.css");
  for (const selector of ['[data-theme="light"] [data-streaming] .tool-shimmer', '[data-theme="light"] .dk-shimmer']) {
    // The last of the selector's rules: the gradient, then the reset.
    const rule = index.split(`${selector} {`).at(-1)?.split("}")[0];
    expect(rule, selector).toMatch(/background:\s*none/);
  }
});

it("sets type's weight and smoothing once, for both themes", () => {
  expect(css("index.css")).toMatch(/--font-weight-normal:\s*430;/);
  expect(css("index.css")).toMatch(/body\s*{\s*@apply [^;]*\bfont-normal antialiased;/);
  expect(css("theme.css")).not.toMatch(/font-smoothing|font-weight/);
});
