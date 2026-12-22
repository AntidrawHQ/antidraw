import { Message } from "@/renderer/components/ui/message";

// `label` reads "Waiting for your answer" while a question holds the turn.
export const MessageShimmer = ({ label = "Working…" }: { label?: string }) => (
  <Message className="justify-start">
    <>
      <style>{`
        @keyframes shimmer-text {
          0% { background-position: 200% center; }
          100% { background-position: -200% center; }
        }
        .shimmer-text {
          background: linear-gradient(
            90deg,
            var(--ad-ink-55) 0%,
            var(--ad-ink-55) 40%,
            var(--ad-ink) 50%,
            var(--ad-ink-55) 60%,
            var(--ad-ink-55) 100%
          );
          background-size: 200% auto;
          -webkit-background-clip: text;
          background-clip: text;
          -webkit-text-fill-color: transparent;
          animation: shimmer-text 2.2s linear infinite;
        }
      `}</style>
      <span className="shimmer-text text-sm font-medium tracking-tight inline-block py-2">
        {label}
      </span>
    </>
  </Message>
);
