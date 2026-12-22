import { RefreshCw } from "lucide-react";
import claudeLogo from "@/renderer/assets/claude-color.svg";

type AuthErrorProps = {
  onSignIn: () => void;
  onRetry: () => void;
};

export const AuthError = ({ onSignIn, onRetry }: AuthErrorProps) => (
  <div className="py-3.5">
    <p className="text-sm font-medium text-(--ad-text-2) leading-normal mb-1">
      You're not signed in to Claude Code.
    </p>
    <p className="text-sm text-(--ad-text-4) leading-normal mb-3">
      Sign in below to open a login window. Once you're done, come back and
      retry your message.
    </p>

    <div className="flex flex-col gap-1">
      <button
        onClick={onSignIn}
        className="flex items-center justify-center gap-1.5 py-2 px-3.5 bg-(--ad-w-06) border border-(--ad-hair-10) rounded-md cursor-pointer text-sm font-medium text-(--ad-text-2) transition-colors w-full box-border hover:bg-(--ad-w-10) light:bg-white light:border-[#E6E6E6] light:shadow-[0_1px_2px_rgba(0,0,0,0.04)] light:hover:bg-black/[0.02]"
      >
        <img
          src={claudeLogo}
          alt="Claude"
          className="w-[13px] h-[13px] shrink-0"
        />
        Sign in to Claude Code
      </button>
      <button
        onClick={onRetry}
        className="flex items-center justify-center gap-1.5 py-2 px-3.5 bg-transparent border border-transparent rounded-md cursor-pointer text-sm text-(--ad-text-4) transition-colors w-full box-border hover:text-(--ad-text-0)"
      >
        <RefreshCw size={13} />
        Retry Message
      </button>
    </div>
  </div>
);
