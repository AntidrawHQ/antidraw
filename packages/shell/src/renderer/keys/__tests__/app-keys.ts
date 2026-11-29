import { afterEach, beforeEach } from "vitest";
import { installKeys } from "../dispatcher";
import { registerAppCommands } from "../app-commands";
import { setRegion } from "../context";

// The app's keys, as main.tsx installs them, for a test file that presses
// keys: each test starts on the canvas, as the app does.
export const useAppKeys = () => {
  let off: (() => void)[] = [];
  beforeEach(() => {
    setRegion("canvas");
    off = [installKeys(), registerAppCommands()];
  });
  afterEach(() => {
    off.forEach((f) => f());
    off = [];
  });
};
