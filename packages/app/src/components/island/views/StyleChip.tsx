import { IconChevronDown, IconChevronRight, IconPalette } from "@tabler/icons-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { EASE_OUT, useShadowRootOf } from "../look";

/**
 * The Style this request uses. A click opens the list of Styles; Tab moves to
 * the next one without it. The name slides up as it changes, so the switch
 * reads as one control turning.
 */
export function StyleChip({
  style,
  styles,
  input,
  onChoose,
  onOpenChange,
  onEdit,
}: {
  style: { id: string; name: string };
  styles: { id: string; name: string }[];
  /** Where focus goes back to when the menu closes. */
  input: RefObject<HTMLTextAreaElement | null>;
  onChoose: (id: string) => void;
  /** Tells the Island the menu opened (and how to close it) or closed. */
  onOpenChange: (close: (() => void) | null) => void;
  onEdit: () => void;
}) {
  const reduce = useReducedMotion();
  const names = useRef<HTMLSpanElement>(null);
  const root = useShadowRootOf(names);
  /**
   * The menu's own top-layer box. The Island clips what overflows it and sits
   * in the top layer, above anything else on the page, so the menu opens in a
   * popover of its own, shown after the Island so it lands above it. It lives
   * beside the Island, not in it: placed inside, the menu would still measure
   * the Island's clipped box as the room it has.
   */
  const layer = useRef<HTMLDivElement>(null);
  const [home, setHome] = useState<Element | null>(null);
  useLayoutEffect(() => setHome(names.current?.closest(".island")?.parentElement ?? null), []);
  // Leaving with the menu open (the Composer sent or closed under it) closes it.
  const reportClosed = useEffectEvent(() => onOpenChange(null));
  useEffect(() => () => reportClosed(), []);
  const [open, setOpen] = useState(false);
  // More Styles below the list's edge: its last row fades rather than ending mid-letter.
  const list = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const fade = () => {
    const el = list.current;
    if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  };
  return (
    <DropdownMenu
      modal={false}
      open={open}
      onOpenChange={(open) => {
        setOpen(open);
        // Closed from outside (Esc goes to the Island first): back to the Composer's box.
        onOpenChange(open ? () => (setOpen(false), input.current?.focus({ preventScroll: true })) : null);
        const el = layer.current;
        if (!open || !el) return;
        try {
          if (el.matches(":popover-open")) el.hidePopover();
          el.showPopover();
        } catch {
          // No Popover API: the layer's z-index still applies.
        }
      }}
      onOpenChangeComplete={(open) => {
        if (open) return fade();
        try {
          layer.current?.hidePopover();
        } catch {
          // Already closed.
        }
      }}
    >
      <DropdownMenuTrigger
        render={<button type="button" tabIndex={-1} />}
        // The chip may cut the name; hovering shows it whole.
        title={styles.length > 1 ? `${style.name} (Tab for the next one)` : style.name}
        aria-label={`Style: ${style.name}`}
        data-style={style.name}
        className="flex min-w-0 items-center gap-1.5 rounded-md bg-foreground/[0.05] py-0.5 pr-1 pl-1.5 text-foreground/75 transition-[color,background-color] duration-150 outline-none hover:bg-foreground/[0.08] hover:text-foreground data-popup-open:bg-foreground/[0.08] data-popup-open:text-foreground"
      >
        <IconPalette className="size-3.5 shrink-0 opacity-80" stroke={1.75} />
        <span ref={names} className="relative grid max-w-[11rem] overflow-hidden">
          <AnimatePresence initial={false} mode="popLayout" root={root}>
            <motion.span
              key={style.name}
              initial={reduce ? { opacity: 0 } : { y: "70%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={reduce ? { opacity: 0 } : { y: "-70%", opacity: 0 }}
              transition={{ duration: 0.18, ease: EASE_OUT }}
              // One cell for both names, so the leaving one never adds a line.
              className="col-start-1 row-start-1 truncate font-medium whitespace-nowrap"
              // Each name keeps its own direction, so an English name on a
              // right-to-left page is cut at its end, not its start.
              dir="auto"
            >
              {style.name}
            </motion.span>
          </AnimatePresence>
        </span>
        <IconChevronDown className="size-3 shrink-0 opacity-60" stroke={2} />
      </DropdownMenuTrigger>
      {home &&
        createPortal(<div ref={layer} popover="manual" className="pebble-layer" data-layer="style-menu" />, home)}
      <DropdownMenuContent
        container={layer}
        positionMethod="fixed"
        sideOffset={6}
        finalFocus={input}
        // Never wider than the screen; only the Styles scroll, so Edit Styles
        // stays in reach however many there are.
        className="flex max-w-[min(20rem,var(--available-width))] min-w-48 flex-col overflow-hidden"
      >
        <DropdownMenuRadioGroup
          ref={list}
          value={style.id}
          onValueChange={(id: string) => onChoose(id)}
          onScroll={fade}
          className={cn(
            "-m-1 min-h-0 overflow-y-auto p-1",
            more && "mask-[linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]",
          )}
        >
          {styles.map((st) => (
            <DropdownMenuRadioItem key={st.id} value={st.id} closeOnClick>
              <span dir="auto" className="truncate">
                {st.name}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onEdit} className="text-muted-foreground">
          <IconPalette stroke={1.75} />
          Edit Styles
          {/* Leaves for the Styles page; in line with the Styles' check. */}
          <IconChevronRight stroke={1.75} className="ms-auto rtl:-scale-x-100" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
