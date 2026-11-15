import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EFFORT_LABELS } from "@/lib/ai/effort";

/** One of a model's reasoning efforts, least first. */
export function EffortSelect({
  efforts,
  value,
  onChange,
}: {
  efforts: string[];
  value: string;
  onChange: (effort: string) => void;
}) {
  return (
    <Select
      value={value}
      onValueChange={(v) => v && onChange(v)}
      items={Object.fromEntries(efforts.map((e) => [e, EFFORT_LABELS[e] ?? e]))}
    >
      <SelectTrigger className="w-[150px]" aria-label="Reasoning">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {efforts.map((e) => (
          <SelectItem key={e} value={e}>
            {EFFORT_LABELS[e] ?? e}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
