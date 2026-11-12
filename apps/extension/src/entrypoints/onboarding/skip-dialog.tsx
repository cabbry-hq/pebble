import { Dialog } from "@base-ui/react/dialog";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";

type Missing = "chatgpt" | "openrouter";

/**
 * Which provider was picked for rewrites but not set up yet (no sign-in, no
 * key), or null when there's nothing to finish: rewrites are off, or ready.
 */
export function useUnfinishedProvider(): Missing | null {
  const [enabled] = useStored(settings.rewritesEnabled);
  const [provider] = useStored(settings.provider);
  const [credentials] = useStored(settings.chatgptCredentials);
  const [key] = useStored(settings.openrouterKey);
  if (!enabled) return null;
  const chosen = provider ?? "chatgpt";
  if (chosen === "chatgpt" && credentials === null) return "chatgpt";
  if (chosen === "openrouter" && key === null) return "openrouter";
  return null;
}

const COPY: Record<Missing, { title: string; body: string; stay: string }> = {
  chatgpt: {
    title: "Continue without signing in?",
    body: "Rewrites need your ChatGPT account. Without it, holding the key does nothing until you sign in from Settings.",
    stay: "Sign in first",
  },
  openrouter: {
    title: "Continue without a key?",
    body: "Rewrites need an OpenRouter key. Without one, holding the key does nothing until you add it in Settings.",
    stay: "Add a key first",
  },
};

/** Asked when Continue would leave the rewrites step with the picked provider not set up. */
export function SkipSignInDialog({
  missing,
  open,
  onStay,
  onSkip,
}: {
  missing: Missing;
  open: boolean;
  onStay: () => void;
  onSkip: () => void;
}) {
  const stay = useRef<HTMLButtonElement>(null);
  const skipped = useRef(false);
  const copy = COPY[missing];
  const keep = () => {
    skipped.current = false;
    onStay();
  };
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && keep()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-[oklch(0.15_0.02_265/0.38)] backdrop-blur-[2px] transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup
          initialFocus={stay}
          // Staying lands on what finishes the setup (the sign-in button, the key box).
          finalFocus={() => (skipped.current ? true : document.querySelector<HTMLElement>("[data-finish-setup]"))}
          className={cn(
            "fixed top-1/2 left-1/2 z-50 flex w-[min(400px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-2 rounded-[22px] bg-card p-6 text-card-foreground outline-none",
            "shadow-[0_24px_64px_-16px_rgb(10_20_60/0.45),0_2px_8px_rgb(10_20_60/0.12)] ring-1 ring-foreground/[0.08]",
            "transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] data-[ending-style]:scale-[0.97] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.97] data-[starting-style]:opacity-0",
          )}
        >
          <Dialog.Title className="text-[18px] leading-tight font-semibold tracking-[-0.015em]">
            {copy.title}
          </Dialog.Title>
          <Dialog.Description className="text-[14px] leading-[1.55] text-muted-foreground">
            {copy.body}
          </Dialog.Description>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              className="text-muted-foreground"
              onClick={() => {
                skipped.current = true;
                onSkip();
              }}
            >
              Skip for now
            </Button>
            <Button ref={stay} onClick={keep}>
              {copy.stay}
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
