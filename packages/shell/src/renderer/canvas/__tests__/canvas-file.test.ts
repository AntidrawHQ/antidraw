import { expect, it } from "vitest";
import { canvasLayout, sitePages } from "../canvas-file";

// What canvas.json keeps of each frame's saved layout (a frame_layouts row).
it("keeps a size set in the size menu and an Auto height, and only says so when they are", () => {
  const row = { workspaceId: "ws", componentName: "Card", x: 10, y: 20, width: 390, height: 844 };
  expect([
    canvasLayout({ ...row, sized: false, autoHeight: false }),
    canvasLayout({ ...row, sized: true, autoHeight: false }),
    canvasLayout({ ...row, sized: true, autoHeight: true }),
  ]).toEqual([
    { componentName: "Card", x: 10, y: 20, width: 390, height: 844 },
    { componentName: "Card", x: 10, y: 20, width: 390, height: 844, sized: true },
    { componentName: "Card", x: 10, y: 20, width: 390, height: 844, sized: true, autoHeight: true },
  ]);
});

it("has a site's pages as they were published, and one from before pages all on one", () => {
  const frames = {
    components: [{ name: "Card" }, { name: "Unplaced" }],
    layouts: [{ componentName: "Card", x: 10, y: 20, width: 390, height: 844 }],
  };
  const pages = [
    { id: "b", name: "Landing", ...frames },
    { id: "a", name: "Empty", components: [], layouts: [] },
  ];
  expect(sitePages({ pages })).toBe(pages);
  expect(sitePages(frames)).toEqual([{ id: "page-1", name: "Page 1", ...frames }]);
});
