import type { CSSProperties } from "react";
import { AntidrawLogo } from "@/renderer/components/UpdateToast";

// Persistent titlebar reminder that an update is waiting. Shown once the user
// dismisses the update toast (X or "Later") so the prompt is recoverable —
// clicking brings the toast back.

type UpdateReminderProps = {
  version: string;
  onClick: () => void;
};

export const UpdateReminder = ({ version, onClick }: UpdateReminderProps) => (
  <button
    onClick={onClick}
    title={`Version ${version} has been downloaded`}
    className="flex items-center gap-1.5 rounded-lg border border-(--ad-hair-06) bg-(--ad-w-04) py-1 pl-1 pr-2 text-[13px] font-medium text-(--ad-text-4) cursor-pointer transition-colors hover:border-(--ad-hair-12) hover:bg-(--ad-w-08) hover:text-(--ad-text-2)"
    style={{ WebkitAppRegion: "no-drag" } as CSSProperties}
  >
    <AntidrawLogo size={16} />
    Update available
  </button>
);
