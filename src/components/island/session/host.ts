import { modalAround } from "@/lib/field/modal";
import { raise } from "@/lib/top-layer";
import type { IslandSession } from "./session";

/** Where each host was mounted (the page's root on a site), to go back to when the Field leaves a modal. */
const mountedAt = new WeakMap<HTMLElement, ParentNode>();

/**
 * Keep the shadow host inside the modal the Field is in, and where it was
 * mounted otherwise. Left outside, the Composer could never keep focus in a
 * modal: the dialog's focus trap pulls it back to the dialog (X's post
 * composer sends it to its close button, and the Island closes), and a modal
 * <dialog> makes everything outside it inert. Inside, the Composer counts as
 * part of the dialog, and a press on the Island is no longer a press outside
 * it. What Pebble draws is in the top layer, so it looks the same either way.
 *
 * Call it whenever the Field changes, with the Island hidden.
 */
export function placeHost(s: IslandSession): void {
  const host = s.shadowHost;
  let mountedIn = mountedAt.get(host);
  if (!mountedIn) {
    mountedIn = host.parentNode ?? document.documentElement;
    mountedAt.set(host, mountedIn);
  }
  const home = (s.field && modalAround(s.field.el)) ?? mountedIn;
  if (host.parentNode === home) return;
  // Taking a node out of the page closes its popovers: open them again after, in the same order.
  const open = [...(host.shadowRoot?.querySelectorAll<HTMLElement>(":popover-open") ?? [])];
  home.append(host);
  for (const el of open) raise(el);
}
