import { useEffect, useRef } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useCreateWorkspaceFlow } from "@/renderer/lib/use-create-workspace-flow";
import { CreateWorkspaceProgress } from "@/renderer/components/CreateWorkspaceProgress";

const ArrowRightIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
    <path
      d="M6 3l5 5-5 5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const CreateWorkspacePage = () => {
  const router = useRouter();
  const { status, npmLines, failedStep, errorMessage, start } =
    useCreateWorkspaceFlow();
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    start("Default Workspace");
  }, [start]);

  // On to the two ways to work on it (./two-ways), which opens the workspace.
  const handleContinue = () => {
    router.navigate({ to: "/onboarding/two-ways" });
  };

  return (
    <div className="min-h-screen w-full flex items-start justify-center bg-(--ad-app) font-sans antialiased p-6 pt-16 cursor-default">
      <div className="flex flex-col max-w-[540px] w-full">
        <h1 className="text-[28px] font-medium text-(--ad-text-strong) m-0 tracking-[-0.04em]">
          {status === "done"
            ? "Workspace ready"
            : "Setting up your first workspace"}
        </h1>
        <p className="text-sm text-(--ad-text-dim) mt-2.5 leading-[1.6]">
          {status === "done" ? (
            <>
              Your workspace has been set up
              <br />
              and is ready to use.
            </>
          ) : (
            <>
              Everything is real code in Antidraw.
              <br />
              You design in code. There is no handoff.
            </>
          )}
        </p>

        {status !== "idle" && (
          <div className="flex items-end gap-4 mt-6 animate-[onb-fadein_0.3s_ease]">
            <div className="flex flex-col flex-1 min-w-0">
              <CreateWorkspaceProgress
                status={status}
                lines={npmLines}
                failedStep={failedStep}
                errorMessage={errorMessage}
                onRetry={() => start("Default Workspace")}
              />

              <button
                onClick={handleContinue}
                disabled={status !== "done"}
                className="mt-6 w-fit flex items-center justify-center gap-2 px-4 py-2 rounded-[10px] border border-(--ad-hair-12) hover:border-white/[0.24] bg-(--ad-w-08) hover:bg-(--ad-w-12) text-[#ccc] text-sm font-medium cursor-pointer disabled:cursor-default disabled:pointer-events-none transition-all duration-200 opacity-100 disabled:opacity-0 light:border-[#E6E6E6] light:hover:border-black/[0.16] light:bg-white light:hover:bg-black/[0.02] light:text-[#1E1E1E] light:shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
              >
                Continue <ArrowRightIcon />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const Route = createFileRoute("/_main/_onboarding/onboarding/create-workspace")({
  component: CreateWorkspacePage,
});
