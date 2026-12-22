import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/renderer/components/ui/dialog";
import { ThemedInput } from "@/renderer/components/ui/themed-input";
import { Button } from "@/renderer/components/ui/button";
import { useSwitchWorkspace } from "@/renderer/lib/workspace-ops";
import { useCreateWorkspaceFlow } from "@/renderer/lib/use-create-workspace-flow";
import { CreateWorkspaceProgress } from "@/renderer/components/CreateWorkspaceProgress";

type CreateWorkspaceDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export const CreateWorkspaceDialog = ({
  open,
  onOpenChange,
}: CreateWorkspaceDialogProps) => {
  const [name, setName] = useState("");
  const switchWorkspace = useSwitchWorkspace();

  const {
    status,
    errorMessage,
    npmLines,
    failedStep,
    isCreating,
    isPending,
    start,
    reset,
  } = useCreateWorkspaceFlow({
      onSuccess: (workspace) => {
        // Brief moment so user sees the final "done" state before close
        setTimeout(() => {
          onOpenChange(false);
          setName("");
          reset();
          // Once closing: the switch's capture waits for the dialog to go,
          // and only so long.
          switchWorkspace(workspace.id);
        }, 600);
      },
    });

  const trimmedName = name.trim();
  const canSubmit = trimmedName.length > 0 && !isPending;

  const handleOpenChange = (next: boolean) => {
    // Block close while creation is in flight
    if (!next && isCreating) return;
    if (!next) {
      setName("");
      reset();
    }
    onOpenChange(next);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    start(trimmedName);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={!isCreating}
        className="bg-(--ad-popover) border-[#2d2d2d] text-(--ad-text-strong) font-sans antialiased light:border-transparent light:shadow-(--ad-popover-shadow)"
        onEscapeKeyDown={(e) => {
          if (isCreating) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (isCreating) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-base font-medium text-(--ad-text-strong) tracking-[-0.01em]">
            Create workspace
          </DialogTitle>
          <DialogDescription className="text-[13px] text-(--ad-text-dim) leading-[1.6]">
            Give your new workspace a name. We'll scaffold the project and
            install dependencies.
          </DialogDescription>
        </DialogHeader>

        {status === "idle" ? (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <ThemedInput
              autoFocus
              placeholder="Workspace name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isCreating}
            />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                className="border-(--ad-hair-12) bg-transparent text-[#ccc] hover:bg-(--ad-w-06) hover:text-(--ad-text-strong) light:text-[#3D3D3D]"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!canSubmit}
                className="border border-(--ad-hair-12) bg-(--ad-w-08) text-(--ad-text-strong) hover:bg-(--ad-w-12) light:border-transparent light:bg-(--ad-primary) light:text-(--ad-primary-fg) light:hover:bg-(--ad-primary-hover)"
              >
                Create
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="flex flex-col">
            <CreateWorkspaceProgress
              status={status}
              lines={npmLines}
              failedStep={failedStep}
              errorMessage={errorMessage}
              onRetry={() => start(trimmedName)}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
