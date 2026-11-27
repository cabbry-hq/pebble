import { create, type CreateTypes } from "canvas-confetti";
import { useEffect, useRef } from "react";
import { usePro } from "@/lib/pro";
import { cn } from "@/lib/utils";

/**
 * Bright, saturated colours: most show on the blue band, the white sheet and
 * the dark one alike (white is for the band and dark mode, blue for the sheet).
 */
const COLORS = ["#FFFFFF", "#FFB020", "#4C8DFF", "#2EC4A0", "#FF5C8A"];

/**
 * Confetti over its container the moment Pro turns on, the sign the key worked.
 * Only that moment: opening a sheet that already says "You have Pebble Pro"
 * stays still. It fills its nearest positioned ancestor (`className="fixed"`
 * for the whole window) and is skipped when the system asks for less motion.
 */
export function ProConfetti({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fire = useRef<CreateTypes | null>(null);
  const pro = usePro();
  // The last answer storage gave; `undefined` (still loading) isn't one.
  const was = useRef(pro);

  useEffect(() => {
    if (!canvas.current) return;
    // No worker: an extension page's rules may refuse one made from a blob.
    const made = create(canvas.current, { resize: true, disableForReducedMotion: true });
    fire.current = made;
    return () => {
      made.reset();
      fire.current = null;
    };
  }, []);

  useEffect(() => {
    const before = was.current;
    if (pro !== undefined) was.current = pro;
    if (before !== false || pro !== true) return;
    const shot = {
      particleCount: 90,
      spread: 65,
      startVelocity: 40,
      gravity: 0.9,
      ticks: 300,
      scalar: 1.1,
      colors: COLORS,
    };
    // Two bursts from the sides, arcing up over the blue band and raining down the sheet.
    void fire.current?.({ ...shot, angle: 60, origin: { x: 0, y: 0.55 } });
    void fire.current?.({ ...shot, angle: 120, origin: { x: 1, y: 0.55 } });
  }, [pro]);

  return (
    <canvas ref={canvas} aria-hidden className={cn("pointer-events-none absolute inset-0 z-20 size-full", className)} />
  );
}
