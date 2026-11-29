import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import { router, queryClient } from "./router";
import { installKeys } from "./keys/dispatcher";
import { registerAppCommands } from "./keys/app-commands";

// The app's keys: one listener for the window, and the commands no component owns.
installKeys();
registerAppCommands();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} context={{ queryClient }} />
    </QueryClientProvider>
  </StrictMode>,
);
