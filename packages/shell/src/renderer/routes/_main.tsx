import { createFileRoute, Outlet, useMatch } from "@tanstack/react-router";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/renderer/components/ui/tooltip";
import { Titlebar } from "@/renderer/components/titlebar";
import { useUpdateSubscription } from "@/renderer/hooks/use-update-status";
import { useUpdateToast } from "@/renderer/hooks/use-update-prompt";
import { useSavePlacesOnClose } from "@/renderer/lib/frame-layout-ops";
import { useTheme } from "@/renderer/lib/theme";

// The main window: its titlebar, the update toast and the toaster, around
// every page it shows.
const MainLayout = () => {
  // Single "update-downloaded" subscription for the app, plus the toast it drives.
  useUpdateSubscription();
  useUpdateToast();
  useSavePlacesOnClose();
  // The tabs are the app's, past sign-in and onboarding.
  const onApp = !!useMatch({ from: "/_main/_authed/", shouldThrow: false });
  const theme = useTheme();

  return (
    <TooltipProvider>
      <div className="flex h-screen w-full flex-col">
        <Titlebar tabs={onApp} />

        <div className="flex-1 overflow-hidden">
          <Outlet />
        </div>

        <Toaster
          theme={theme}
          position="bottom-right"
          toastOptions={{
            // Strip sonner's default card styling so our custom card owns the look.
            unstyled: true,
          }}
        />
      </div>
    </TooltipProvider>
  );
};

export const Route = createFileRoute("/_main")({
  component: MainLayout,
});
