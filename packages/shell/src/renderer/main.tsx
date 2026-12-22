import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import { router, queryClient } from "./router";
import { installKeys } from "./keys/dispatcher";
import { applyTheme } from "./lib/theme";

// The saved theme, before React renders, and its changes from here on
// (lib/theme.ts). index.html has already put it on <html> for the first paint.
applyTheme();

// The app's keys: one listener for the window. Each command is registered by
// what owns it, while it's mounted (keys/keymap).
installKeys();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} context={{ queryClient }} />
    </QueryClientProvider>
  </StrictMode>,
);
