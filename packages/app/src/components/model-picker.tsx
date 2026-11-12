import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { request, type ModelOption } from "@/lib/messages";
import type * as settings from "@/lib/storage";

/** The provider's models, searchable. Used by AI settings and onboarding. */
export function ModelPicker({
  provider,
  value,
  onChange,
  className,
}: {
  provider: settings.Provider;
  value: string | null;
  onChange: (id: string) => void;
  className?: string;
}) {
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    request("models:list", { provider })
      .then((m) => live && setModels(m))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [provider, attempt]);

  const selected = useMemo(
    () => models?.find((m) => m.id === value) ?? (value ? { id: value, name: value } : null),
    [models, value],
  );

  if (error) {
    return (
      <Button variant="outline" size="sm" onClick={() => setAttempt((a) => a + 1)} title={error}>
        Couldn't load models. Retry
      </Button>
    );
  }
  return (
    <Combobox
      items={models ?? []}
      value={selected}
      onValueChange={(m: ModelOption | null) => m && onChange(m.id)}
      itemToStringLabel={(m: ModelOption) => m.name}
      isItemEqualToValue={(a: ModelOption, b: ModelOption) => a.id === b.id}
    >
      <ComboboxInput
        className={className ?? "w-[240px]"}
        aria-label="Model"
        placeholder={models ? "Search models" : "Loading models…"}
        disabled={!models}
      />
      <ComboboxContent>
        <ComboboxEmpty>No model matches.</ComboboxEmpty>
        <ComboboxList>
          {(m: ModelOption) => (
            <ComboboxItem key={m.id} value={m}>
              <span className="truncate">{m.name}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
