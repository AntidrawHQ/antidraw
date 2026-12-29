import "./e2e-env"; // must stay the first import — see e2e-env.ts
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { listComponents } from "@/main/api/services/component.service";

const newWorkspace = () => {
  const id = crypto.randomUUID();
  const parent = path.join(process.env.ANTIDRAW_ROOT!, "workspaces", id, "source/src/components");
  mkdirSync(parent, { recursive: true });
  return { id, folder: path.join(parent, "user-components") };
};

test("no folder yet is no components", async () => {
  expect((await listComponents(newWorkspace().id))._unsafeUnwrap()).toEqual([]);
});

test("a folder that can't be read is an error, not an empty canvas", async () => {
  const { id, folder } = newWorkspace();
  // A file in its place: readdir fails for any user, root included.
  writeFileSync(folder, "");
  expect((await listComponents(id))._unsafeUnwrapErr()).toMatchObject({ status: 500, code: "FS_ERROR" });
});
