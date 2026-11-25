import { useEffect, useRef } from "react";
import ReactDOM from "react-dom/client";
import { IslandApp } from "@/components/island/IslandApp";
import { setMirrorHost } from "@/lib/field/caret";
import { createShadowMount } from "./shadow";

/**
 * A real text box with the real Island on it, wired to the word engine and
 * the AI through the background worker exactly as on a site. Content scripts
 * never run on extension pages, so this page mounts the Island itself.
 */
export function Practice({ placeholder }: { placeholder: string }) {
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const { host, shadow, mount } = createShadowMount("pebble-island");
    setMirrorHost(shadow);
    const root = ReactDOM.createRoot(mount);
    root.render(<IslandApp host={host} />);
    // After the step's fade in, so the caret lands in a box that is already there.
    const id = window.setTimeout(() => field.current?.focus(), 250);
    return () => {
      window.clearTimeout(id);
      // Unmounting a root synchronously from inside this page's own commit
      // makes React warn; the next task is soon enough.
      window.setTimeout(() => {
        root.unmount();
        host.remove();
      });
    };
  }, []);

  return (
    <textarea
      ref={field}
      aria-label="Practice text box"
      placeholder={placeholder}
      spellCheck={false}
      rows={4}
      className="-mx-6 block w-[calc(100%+3rem)] resize-none border-y border-border bg-transparent px-6 py-4 text-[16px] leading-6 transition-[border-color] duration-150 outline-none placeholder:text-muted-foreground focus:border-ring sm:-mx-8 sm:w-[calc(100%+4rem)] sm:px-8"
    />
  );
}
