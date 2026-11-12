import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { request } from "@/lib/messages";
import { cn } from "@/lib/utils";

/**
 * The box for the license key Polar emails after a purchase. Pro turns on as
 * soon as the key checks out; the sheet or page around it notices by itself.
 */
export function KeyForm({ className, autoFocus }: { className?: string; autoFocus?: boolean }) {
  const [key, setKey] = useState("");
  const [state, setState] = useState<"idle" | "checking">("idle");
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  const submit = async () => {
    setState("checking");
    setError(null);
    try {
      await request("pro:activate", { key });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setState("idle");
  };

  return (
    <form
      className={cn("flex w-full flex-col gap-1.5", className)}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label htmlFor={id} className="text-left text-[12.5px] font-medium">
        License key
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="Paste your key"
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          // Pebble's own suggestions stay out of this box, on pages too.
          data-pebble-ignore=""
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="h-9 font-mono text-[13px] placeholder:font-sans"
        />
        <Button
          type="submit"
          variant="outline"
          className="h-9 shrink-0 rounded-lg"
          disabled={!key.trim() || state === "checking"}
        >
          {state === "checking" ? "Checking…" : "Activate"}
        </Button>
      </div>
      <p
        id={`${id}-error`}
        aria-live="polite"
        className="min-h-0 text-left text-[12.5px] text-destructive empty:hidden"
      >
        {error}
      </p>
    </form>
  );
}
