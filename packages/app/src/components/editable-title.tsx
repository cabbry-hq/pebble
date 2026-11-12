import { IconPencil } from "@tabler/icons-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const TEXT = "text-[15px] font-semibold tracking-[-0.01em]";

/**
 * A card's title you rename in place. A muted pencil sits right after the
 * text, so it reads as editable at a glance. The input still spans the row:
 * the pencil lets clicks through to it, so clicking the pencil (or anywhere
 * past the text) puts the caret at the end. The pencil fades while you type
 * and keeps its place, so nothing moves.
 */
export function EditableTitle({
  value,
  placeholder,
  className,
  ...props
}: Omit<ComponentProps<"input">, "type" | "value"> & { value: string }) {
  return (
    <div className={cn("relative h-9 min-w-0 flex-1", className)}>
      <input
        type="text"
        spellCheck={false}
        autoComplete="off"
        {...props}
        value={value}
        placeholder={placeholder}
        className={cn(
          "peer size-full rounded-md bg-transparent pr-8 pl-2 outline-none",
          TEXT,
          "transition-[background-color] duration-150 placeholder:font-normal placeholder:text-muted-foreground",
          "hover:bg-foreground/[0.035] focus-visible:bg-foreground/[0.035] focus-visible:ring-2 focus-visible:ring-ring",
        )}
      />
      {/* An invisible copy of the text, as wide as what's shown, puts the pencil right after it. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 flex max-w-full items-center pr-2.5 pl-2 transition-opacity duration-150 peer-focus:opacity-0"
      >
        <span className={cn("invisible truncate whitespace-pre", TEXT, !value && "font-normal")}>
          {value || placeholder}
        </span>
        <IconPencil stroke={1.75} className="ml-1.5 size-3.5 shrink-0 text-muted-foreground" />
      </div>
    </div>
  );
}
