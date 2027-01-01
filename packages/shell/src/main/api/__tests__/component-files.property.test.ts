// Imported FIRST: relocates ~/.antidraw to a fresh tmp dir — see e2e-env.ts.
import "./e2e-env";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/libsql/migrator";
import fc from "fast-check";
import { beforeAll, expect, test } from "vitest";
import { workspaceController } from "@/main/api/controllers/workspace.controller";
import { frameLayouts } from "@/main/api/models/frame-layout.model";
import { workspaces } from "@/main/api/models/workspace.model";
import { listFrames, placeFrames } from "@/main/api/services/frames.service";
import { db } from "@/main/db";

// A batch of new frames against the ones already there: all of it is made, or
// none, and one already there keeps its file and its place. Names from a
// few letters in both cases, so batches collide with themselves and with
// the files, as macOS's file system sees names (case ignored).

const ROOT = process.env.ANTIDRAW_ROOT!;
const workspaceId = crypto.randomUUID();
const componentsDir = path.join(ROOT, "workspaces", workspaceId, "source", "src", "components", "user-components");

const letter = fc.constantFrom("A", "a", "B", "b", "C");
const files = () =>
  Object.fromEntries(readdirSync(componentsDir).map((f) => [f, readFileSync(path.join(componentsDir, f), "utf-8")]));

const at = (x: number) => ({ x, y: 0, width: 100, height: 100 });
// Where each frame is, by its file.
const places = async () =>
  Object.fromEntries((await listFrames(workspaceId))._unsafeUnwrap().map((f) => [`${f.name}.tsx`, f.layout?.x]));

beforeAll(async () => {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../db/drizzle", import.meta.url)) });
  await db.insert(workspaces).values({ id: workspaceId, name: "w" });
});

test("makes the whole batch or none of it, and never changes a frame that's there", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.uniqueArray(letter, { maxLength: 3, selector: (n) => n.toLowerCase() }),
      fc.array(letter, { minLength: 1, maxLength: 4 }),
      async (existing, batch) => {
        rmSync(componentsDir, { recursive: true, force: true });
        mkdirSync(componentsDir, { recursive: true });
        for (const name of existing) writeFileSync(path.join(componentsDir, `${name}.tsx`), `// old ${name}\n`);
        await db.delete(frameLayouts);
        await placeFrames(workspaceId, existing.map((componentName, i) => ({ componentName, ...at(-1 - i) })));
        const before = files();
        const placesBefore = await places();

        const res = await workspaceController.request(`/${workspaceId}/frames`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ frames: batch.map((name, i) => ({ name, source: `// new ${name} ${i}\n`, layout: at(i) })) }),
        });

        const lower = batch.map((n) => n.toLowerCase());
        const clash = new Set(lower).size !== lower.length;
        const taken = lower.some((n) => existing.some((e) => e.toLowerCase() === n));
        const expected = clash ? 400 : taken ? 409 : 200;
        expect(res.status).toBe(expected);
        if (expected === 200) {
          expect(files()).toEqual({
            ...before,
            ...Object.fromEntries(batch.map((name, i) => [`${name}.tsx`, `// new ${name} ${i}\n`])),
          });
          expect(await places()).toEqual({
            ...placesBefore,
            ...Object.fromEntries(batch.map((name, i) => [`${name}.tsx`, i])),
          });
        } else {
          expect(files()).toEqual(before);
          expect(await places()).toEqual(placesBefore);
        }
      },
    ),
    { numRuns: 60 },
  );
});
