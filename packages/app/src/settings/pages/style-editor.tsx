import { IconArrowBackUp, IconPlayerPause, IconStar, IconStarFilled, IconTrash } from "@tabler/icons-react";
import { EditableTitle } from "@/components/editable-title";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import * as settings from "@/lib/storage";
import { STYLE_NAME_MAX } from "@/lib/style-name";
import { useDraft } from "@/lib/use-draft";
import { cn } from "@/lib/utils";
import { PANEL } from "../layout";

/** Saved once its name and directions are what you typed. */
const sameText = (a: settings.Style, b: settings.Style) => a.name === b.name && a.prompt === b.prompt;

export function StyleEditor({
  style,
  isDefault,
  canDelete,
  locked,
  onChange,
  onMakeDefault,
  onDelete,
  onUseInstead,
}: {
  style: settings.Style;
  isDefault: boolean;
  canDelete: boolean;
  /** Free, past the limit: rewrites don't use it, and it can't be the default. */
  locked: boolean;
  onChange: (patch: Partial<settings.Style>) => void;
  onMakeDefault: () => void;
  onDelete: () => void;
  onUseInstead: () => void;
}) {
  // What you type shows until storage has it, so the field never falls back
  // to the stored name in between; a save still waiting goes out on unmount.
  const {
    value,
    set: save,
    saving,
  } = useDraft(style, (next) => onChange({ name: next.name, prompt: next.prompt }), { same: sameText });
  const isOriginal = style.id === settings.DEFAULT_STYLE_ID;

  return (
    <div id="style-editor" className={PANEL}>
      {/* The name is the card's title, edited in place; what the Style is to you sits beside it. */}
      <div className="flex items-center gap-2 py-2 pr-2 pl-2">
        <EditableTitle
          aria-label="Style name"
          value={value.name}
          maxLength={STYLE_NAME_MAX}
          placeholder="Name this Style"
          onChange={(e) => save({ ...value, name: e.target.value })}
        />
        {isDefault ? (
          <span className="flex h-7 shrink-0 items-center gap-1 rounded-full bg-primary/[0.09] px-2.5 text-[12px] font-medium text-primary dark:bg-primary/[0.18] dark:text-[oklch(0.8_0.11_256)]">
            <IconStarFilled className="size-3" /> Your default
          </span>
        ) : (
          !locked && (
            <Button variant="outline" size="sm" onClick={onMakeDefault}>
              <IconStar data-icon="inline-start" /> Make default
            </Button>
          )
        )}
        {canDelete && !isDefault && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${value.name || "this Style"}`}
            className="text-muted-foreground hover:text-destructive"
            onClick={onDelete}
          >
            <IconTrash />
          </Button>
        )}
      </div>
      {locked && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-muted/55 px-4 py-2.5 text-[12.5px] text-muted-foreground dark:bg-foreground/[0.025]">
          <IconPlayerPause className="size-3.5 shrink-0" stroke={2} />
          <span>Paused on free, so rewrites don&apos;t use it.</span>
          <button
            type="button"
            onClick={onUseInstead}
            className="rounded-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring dark:text-[oklch(0.78_0.12_256)]"
          >
            Use it instead of another
          </button>
        </div>
      )}
      <Textarea
        aria-label={`Directions for ${value.name || "this Style"}`}
        value={value.prompt}
        placeholder="For example: Fix grammar. Keep it short and friendly."
        onChange={(e) => save({ ...value, prompt: e.target.value })}
        className={cn(
          "min-h-[200px] resize-none rounded-none border-0 bg-transparent px-4 py-3.5 text-[14px] leading-6 shadow-none",
          "focus-visible:ring-0 dark:bg-transparent",
        )}
      />
      <div className="flex min-h-10 items-center justify-between gap-3 px-4 py-1.5 text-[12px] text-muted-foreground">
        <span className="min-w-0 text-pretty">
          <span aria-live="polite" className="text-foreground/70">
            {saving ? "Saving…" : "Saved"}
          </span>
          <span className="hidden sm:inline"> · What you type in the Composer comes first where the two differ.</span>
        </span>
        {isOriginal && (
          <Button
            variant="ghost"
            size="sm"
            className="-mr-2.5 shrink-0"
            disabled={value.prompt === settings.DEFAULT_SYSTEM_PROMPT}
            onClick={() => save({ ...value, prompt: settings.DEFAULT_SYSTEM_PROMPT })}
          >
            <IconArrowBackUp data-icon="inline-start" /> Reset
          </Button>
        )}
      </div>
    </div>
  );
}
