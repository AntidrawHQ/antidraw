import { vi } from "vitest";
import { app } from "@/main/api";
import { APP_KEY } from "@/main/lib/app-key";

// The window's end of the app's API for a test in node: its requests go to
// the real routes, over a connection the test can take down. Call it before
// importing the renderer's api.
export const connectWindow = () => {
  let down = false;
  let cut = () => {};
  vi.stubGlobal("document", { addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal("window", {
    electronAPI: { appKey: APP_KEY },
    setTimeout,
    clearTimeout,
    fetch: async (url: string, init: RequestInit) => {
      if (down) throw new TypeError("Failed to fetch");
      const connection = new AbortController();
      cut = () => connection.abort();
      const signal = AbortSignal.any([init.signal!, connection.signal]);
      return app.request(url.replace("antidraw://app", ""), { ...init, signal });
    },
  });
  return {
    // Ends the stream that's open, and refuses new ones until up().
    down: () => {
      down = true;
      cut();
    },
    up: () => {
      down = false;
    },
  };
};
