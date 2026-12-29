import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

// What changed in main reaches the window over one stream, GET /api/events
// (event.controller). Something new to say is an event in shared/app-events,
// not another stream. The others here are each a single task's own progress,
// or a chat's words; comments and edits are to move onto the one.
const src = path.resolve(import.meta.dirname, "../..");
const opened = (call: RegExp) =>
  readdirSync(src, { recursive: true, encoding: "utf-8" })
    .filter((file) => /\.tsx?$/.test(file) && !file.includes("__tests__"))
    .sort()
    .flatMap((file) => {
      const count = readFileSync(path.join(src, file), "utf-8").match(call)?.length ?? 0;
      return count ? [`${file}: ${count}`] : [];
    });

test("no event stream but these", () => {
  expect({ main: opened(/\bstreamSSE\(/g), window: opened(/\b(fetchEventSource|new EventSource)\(/g) }).toMatchInlineSnapshot(`
    {
      "main": [
        "main/api/controllers/comment.controller.ts: 1",
        "main/api/controllers/edit.controller.ts: 1",
        "main/api/controllers/event.controller.ts: 1",
        "main/api/controllers/workspace.controller.ts: 3",
        "main/api/index.ts: 1",
      ],
      "window": [
        "renderer/lib/api.ts: 4",
      ],
    }
  `);
});
