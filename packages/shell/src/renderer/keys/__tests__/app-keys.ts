import { afterEach, beforeEach } from "vitest";
import { installKeys, registerCommand } from "../dispatcher";
import { toggleAll, toggleSide } from "../WorkspaceKeys";

// The app's keys, as main.tsx installs them, with the workspace view's own
// (WorkspaceKeys, as App mounts it), for a test file that presses keys.
export const useAppKeys = () => {
  let off: (() => void)[] = [];
  beforeEach(() => {
    off = [installKeys(), registerCommand("panels.toggleSide", toggleSide), registerCommand("panels.toggleAll", toggleAll)];
  });
  afterEach(() => {
    off.forEach((f) => f());
    off = [];
  });
};
