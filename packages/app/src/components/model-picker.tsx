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

  // The box keeps its place and size while the list loads or fails: what's
  // happening shows inside the list instead (no layout shift).
  return (
    <Combobox
      items={models ?? []}
      value={selected}
      onValueChange={(m: ModelOption | null) => m && onChange(m.id, m)}
      itemToStringLabel={(m: ModelOption) => m.name}
      isItemEqualToValue={(a: ModelOption, b: ModelOption) => a.id === b.id}
    >
      <ComboboxInput className={className ?? "w-[240px]"} aria-label="Model" placeholder="Search models" />
      <ComboboxContent>
        <ComboboxEmpty>
          {models ? (
            "No model matches."
          ) : error ? (
            <span className="flex items-center gap-2" title={error}>
              Couldn't load models.
              <Button variant="link" size="sm" className="h-auto p-0" onClick={retry}>
                Retry
              </Button>
            </span>
          ) : (
            "Loading models…"
          )}
        </ComboboxEmpty>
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
