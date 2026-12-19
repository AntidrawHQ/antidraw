import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import antidrawIcon from "@/renderer/assets/antidraw-icon.svg";
import { track } from "@/renderer/lib/analytics";
import { useMountEffect } from "@/renderer/hooks/use-mount-effect";

const LoginPage = () => {
  const router = useRouter();

  useMountEffect(() => track("welcome_viewed"));

  const handleSignIn = () => {
    track("onboarding_started");
    router.navigate({ to: "/onboarding/create-workspace" });
  };

  return (
    <div className="flex h-full w-full items-start justify-center bg-(--ad-app) p-6 pt-16 cursor-default antialiased">
      <div className="flex flex-col max-w-[540px] w-full">
        <img src={antidrawIcon} alt="Antidraw" className="w-10 h-10 mb-5" />
        <h1 className="text-[28px] font-medium text-(--ad-text-strong) m-0">
          Welcome to
          <br />
          Antidraw
        </h1>
        <p className="text-sm text-(--ad-text-dim) mt-2.5 leading-relaxed">
          An infinite design canvas for your coding agents.
        </p>
        <button
          onClick={handleSignIn}
          className="mt-8 w-fit flex items-center justify-center gap-2 py-2 px-4 rounded-[10px] border border-(--ad-hair-12) bg-(--ad-w-08) text-[#ccc] text-sm font-medium cursor-pointer transition-all duration-200 ease-out hover:bg-(--ad-w-12) hover:border-white/24 light:border-[#E6E6E6] light:bg-white light:text-[#1E1E1E] light:shadow-[0_1px_2px_rgba(0,0,0,0.04)] light:hover:bg-black/[0.02] light:hover:border-black/[0.16]"
        >
          Create your first workspace!
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
};

export const Route = createFileRoute("/_main/login")({
  component: LoginPage,
});
