import { Switch } from "@/components/ui/switch";
import { request } from "@/lib/messages";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";

/**
 * Dev builds only (`pnpm dev`): turns Pro on and off without the payment
 * service. The switch stores a test licence, which the background leaves
 * alone; "Real" drops it and asks the payment service again. Callers render
 * it behind `import.meta.env.DEV`, so store builds never ship it.
 */
export function DevProSwitch() {
  const [license, setLicense] = useStored(settings.license);
  if (!license) return null;
  const faked = license.source === "test";

  const useReal = async () => {
    await settings.license.setValue({ paid: false });
    await request("pro:refresh", null);
  };

  return (
    <div className="flex items-center gap-1.5 rounded-md border border-dashed border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">
      <span className="font-medium">Dev Pro</span>
      <Switch
        size="sm"
        aria-label="Pretend Pro is bought"
        checked={license.paid}
        onCheckedChange={(paid) => setLicense({ paid, source: "test" })}
      />
      {faked && (
        <button type="button" className="underline-offset-2 hover:underline" onClick={() => void useReal()}>
          Real
        </button>
      )}
    </div>
  );
}
