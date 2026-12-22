import { useEffect, useRef } from "react";
import type { WorkspaceFlowStatus } from "@/renderer/lib/use-create-workspace-flow";

// Inline log: the mini terminal renders inside the active step itself,
// indented to align with the step label. No fill — just a very subtle border.
// Auto-scrolls as npm output streams in. On error the failed step gets a red
// X, the log stays open with npm ERR! lines tinted, and a retry affordance
// appears under the failed step.

// A step of the list; `streams` for one that runs npm, whose output it shows.
export type ProgressStep<Key extends string = string> = { key: Key; label: string; streams?: boolean };

// A new workspace from the template. A fork has its own (published/Fork.tsx).
const CREATE_STEPS: ProgressStep[] = [
  { key: "CREATING_DIRECTORY", label: "Creating directory" },
  { key: "SCAFFOLDING_PROJECT", label: "Scaffolding project", streams: true },
  { key: "INSTALLING_DEPENDENCIES", label: "Installing dependencies", streams: true },
  { key: "SAVING_WORKSPACE", label: "Saving workspace" },
];

const ICON_SIZE = 18;

const CheckCircleIcon = () => (
  <svg
    aria-hidden="true"
    width={ICON_SIZE}
    height={ICON_SIZE}
    viewBox="0 0 24 24"
    fill="light-dark(#6b5acf, #7c6cd6)"
  >
    <path d="M17 3.34a10 10 0 1 1 -14.995 8.984l-.005 -.324l.005 -.324a10 10 0 0 1 14.995 -8.336zm-1.293 5.953a1 1 0 0 0 -1.32 -.083l-.094 .083l-3.293 3.292l-1.293 -1.292l-.094 -.083a1 1 0 0 0 -1.403 1.403l.083 .094l2 2l.094 .083a1 1 0 0 0 1.226 0l.094 -.083l4 -4l.083 -.094a1 1 0 0 0 -.083 -1.32z" />
  </svg>
);

const XCircleIcon = () => (
  <svg
    aria-hidden="true"
    width={ICON_SIZE}
    height={ICON_SIZE}
    viewBox="0 0 24 24"
    fill="var(--ad-danger-strong)"
  >
    <path d="M17 3.34a10 10 0 1 1 -14.995 8.984l-.005 -.324l.005 -.324a10 10 0 0 1 14.995 -8.336zm-6.489 5.8a1 1 0 0 0 -1.218 1.567l1.292 1.293l-1.292 1.293l-.083 .094a1 1 0 0 0 1.497 1.32l1.293 -1.292l1.293 1.292l.094 .083a1 1 0 0 0 1.32 -1.497l-1.292 -1.293l1.292 -1.293l.083 -.094a1 1 0 0 0 -1.497 -1.32l-1.293 1.292l-1.293 -1.292l-.094 -.083z" />
  </svg>
);

const HalfCircleIcon = ({ active }: { active: boolean }) => (
  <svg
    aria-hidden="true"
    width={ICON_SIZE}
    height={ICON_SIZE}
    viewBox="0 0 24 24"
    fill="none"
    stroke={active ? "light-dark(#9a6700, #e8a040)" : "var(--ad-text-4)"}
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={active ? "animate-spin" : undefined}
  >
    <path d="M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0 -18z" />
    <path d="M12 3v18" />
    <path d="M12 14l7 -7" />
    <path d="M12 19l8.5 -8.5" />
    <path d="M12 9l4.5 -4.5" />
  </svg>
);

const stepIndex = (
  steps: ProgressStep[],
  status: WorkspaceFlowStatus<string>,
  failedStep: string | null,
): number =>
  status === "done"
    ? steps.length
    : status === "error"
      ? steps.findIndex((s) => s.key === failedStep)
      : steps.findIndex((s) => s.key === status);

const lineTone = (line: string): string =>
  // npm >= 10.2 prints "npm error"; older versions print "npm ERR!"
  /^npm (error|ERR!)/.test(line)
    ? "text-[#e08a86] light:text-[#CC3110]"
    : /attempt \d+ failed/.test(line)
      ? "text-[#c99a62] light:text-[#9A6700]"
      : "text-(--ad-text-4)";

export const CreateWorkspaceProgress = <Step extends string>({
  status,
  lines,
  failedStep,
  errorMessage,
  onRetry,
  steps = CREATE_STEPS as ProgressStep<Step>[],
  doneLabel = "Workspace created",
}: {
  status: WorkspaceFlowStatus<Step>;
  lines: string[];
  failedStep: Step | null;
  errorMessage: string | null;
  /** Left out when trying again wouldn't help: there's then no Try again. */
  onRetry?: () => void;
  steps?: ProgressStep<Step>[];
  /** Read out once it's done. */
  doneLabel?: string;
}) => {
  const hasError = status === "error";
  const current = stepIndex(steps, status, failedStep);
  const logRef = useRef<HTMLDivElement>(null);

  // Pin the log to the bottom as new lines stream in
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const currentLabel = steps[current]?.label;
  const announcement =
    status === "done"
      ? doneLabel
      : hasError
        ? `${currentLabel ?? "Workspace creation"} failed`
        : currentLabel
          ? `${currentLabel}…`
          : "";

  return (
    <div className="flex flex-col">
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
      {steps.map((step, i) => {
        const isFailed = hasError && current === i;
        const isDone = !isFailed && (status === "done" || current > i);
        const isActive = !hasError && status !== "done" && current === i;
        const showLog =
          (isActive || isFailed) && !!step.streams && lines.length > 0;

        return (
          <div key={step.key}>
            <div className="flex items-center gap-2.5 py-2.5">
              <div className="flex shrink-0">
                {isFailed ? (
                  <XCircleIcon />
                ) : isDone ? (
                  <CheckCircleIcon />
                ) : (
                  <HalfCircleIcon active={isActive} />
                )}
              </div>
              <span
                className={
                  "text-[13px] " +
                  (isFailed
                    ? "font-medium text-(--ad-text-strong)"
                    : isDone || isActive
                      ? "text-(--ad-text-strong) "
                      : "text-(--ad-text-4) ") +
                  (isActive ? "font-medium" : "")
                }
              >
                {step.label}
              </span>
            </div>

            {step.streams ? (
              <div
                className={
                  "grid transition-[grid-template-rows,opacity] duration-300 ease-out " +
                  (showLog
                    ? "grid-rows-[1fr] opacity-100"
                    : "grid-rows-[0fr] opacity-0")
                }
              >
                <div className="overflow-hidden">
                  <div className="pb-2 pl-[28px]">
                    <div
                      ref={isActive || isFailed ? logRef : undefined}
                      className={
                        "h-[96px] overflow-y-auto rounded-md border px-3 py-2 transition-colors duration-300 " +
                        (isFailed
                          ? "border-(--ad-danger-strong)/25"
                          : "border-(--ad-hair-07)")
                      }
                    >
                      {showLog
                        ? lines.map((line, j) => (
                            <span
                              key={j}
                              className={
                                "block truncate font-mono text-[11px] leading-[1.7] " +
                                (j === lines.length - 1 && !isFailed
                                  ? "text-[#c5c5c5] light:text-[#3D3D3D]"
                                  : lineTone(line))
                              }
                            >
                              {line}
                            </span>
                          ))
                        : null}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {isFailed ? (
              <div className="flex items-center justify-between gap-3 pb-2 pl-[28px] animate-in fade-in-0 slide-in-from-bottom-1 duration-300">
                <span
                  role="alert"
                  className="text-[12px] leading-[1.5] text-[#b98785] light:text-[#CC3110]"
                >
                  {errorMessage}
                </span>
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="shrink-0 rounded-md border border-(--ad-hair-08) bg-(--ad-w-06) px-2.5 py-1 text-[12px] font-medium text-(--ad-text-strong) transition-colors hover:bg-(--ad-w-10) light:border-[#E6E6E6] light:bg-white light:shadow-[0_1px_2px_rgba(0,0,0,0.04)] light:hover:bg-black/[0.02]"
                  >
                    Try again
                  </button>
                )}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
};
