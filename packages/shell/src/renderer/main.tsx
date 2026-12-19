import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import { router, queryClient } from "./router";
import { installKeys } from "./keys/dispatcher";
import { applyTheme } from "./lib/theme";

// The saved theme on <html>, before anything paints (lib/theme.ts).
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
