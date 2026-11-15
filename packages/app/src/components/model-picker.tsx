import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import type { ModelOption } from "@/lib/messages";
import type * as settings from "@/lib/storage";
import { useModels } from "./use-models";

/** The provider's models, searchable. Used by AI settings and onboarding. */
export function ModelPicker({
  provider,
  value,
  onChange,
  className,
}: {
  provider: settings.Provider;
  value: string | null;
  onChange: (id: string, model: ModelOption) => void;
  className?: string;
}) {
  const { models, error, retry } = useModels(provider);

  const selected = useMemo(
    () => models?.find((m) => m.id === value) ?? (value ? { id: value, name: value } : null),
    [models, value],
  );

  if (error) {
    return (
      <Button variant="outline" size="sm" onClick={retry} title={error}>
        Couldn't load models. Retry
      </Button>
    );
  }
  return (
    <Combobox
      items={models ?? []}
      value={selected}
      onValueChange={(m: ModelOption | null) => m && onChange(m.id, m)}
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
