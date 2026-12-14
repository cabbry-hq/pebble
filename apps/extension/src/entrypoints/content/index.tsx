import "~/lib/use-chrome";
import ReactDOM from "react-dom/client";
import { browser, type ContentScriptContext } from "#imports";
import { IslandApp, loadIslandFont } from "@/components/island/IslandApp";
import { guardKeys } from "@/lib/early-keys";
import { setMirrorHost } from "@/lib/field/caret";
import { onDrawnChange, setSiteField } from "@/lib/field/drawn";
import { focusedEditable, setSiteIgnore } from "@/lib/field/field";
import { pollFocus } from "@/lib/field/focus-poll";
import { setSiteSkip } from "@/lib/field/skip";
import { setSiteQuiet } from "@/lib/marks/quiet";
import { setTabHost, siteRule } from "@/lib/sites";
import { askTabHost, HERE, type HereReply } from "~/lib/here";
// Both inlined into the bundle: a page never loads a chrome-extension:// URL
// for the Island, so nothing needs to be web-accessible (sites can't probe for
// it) and Chrome has no cross-origin load to complain about.
import islandCss from "@/components/island/island.css?inline";

export default defineContentScript({
  matches: ["<all_urls>"],
  // Site quirks (including where to stay off) live in src/lib/sites/, not here.
  allFrames: true,
  // Editors like TinyMCE and Proton Mail type inside an about:blank iframe.
  matchAboutBlank: true,
  matchOriginAsFallback: true,
  cssInjectionMode: "manual",
  // Before the page's scripts, so the key guard below listens ahead of the page.
  runAt: "document_start",

  async main(ctx) {
    // Per-site behaviour lives in src/lib/sites/ (e.g. off in Google Docs).
    const site = siteRule();
    watchOrphaned(ctx);
    // The popup asks the page whether Pebble runs in it. No answer means the
    // tab was opened before Pebble was installed or reloaded.
    if (window === window.top) {
      browser.runtime.onMessage.addListener((message: unknown, _sender, reply) => {
        if ((message as { type?: string } | null)?.type !== HERE) return;
        reply({ off: !!site?.off } satisfies HereReply);
      });
    }
    if (site?.off) return;
    // First, before any listener of the page's: a lone Charge key held in a
    // Field is Pebble's, and the page must not hear it (Outlook's key tips).
    // A site that keeps its keys (Sheets) hears them as before.
    if (!site?.noKeys) guardKeys();
    setSiteIgnore(site?.ignore);
    setSiteSkip(site?.skip);
    setSiteQuiet(site?.quiet);
    setSiteField(site?.field);

    // A frame's site is the tab's ("Off on this site", the site's Style), which a
    // frame from another site can't read: the background knows the tab's address.
    const tabHost = window === window.top ? null : askTabHost();

    // Mount lazily: most pages and frames never get a text field focused.
    const firstField = () =>
      new Promise<void>((resolve) => {
        if (focusedEditable()) return resolve();
        const stop = () => {
          document.removeEventListener("focusin", onFocus, true);
          stopDrawn();
          stopPoll();
        };
        const onFocus = () => {
          if (!focusedEditable()) return;
          stop();
          resolve();
        };
        document.addEventListener("focusin", onFocus, true);
        // A Field the site draws itself (Google Docs) tells its own focus: the page's focusin doesn't.
        const stopDrawn = onDrawnChange(onFocus);
        // Focus no event told of (a box focused before this ran, then made editable).
        const stopPoll = pollFocus(() => false, onFocus);
        ctx.onInvalidated(stop);
      });
    await firstField();
    if (tabHost) setTabHost(await tabHost);
    if (ctx.isInvalid) return;

    loadIslandFont();
    const ui = await createShadowRootUi(ctx, {
      name: "pebble-island",
      // Tokens are written for :root; inside the shadow root they belong on :host.
      css: islandCss.replaceAll(":root", ":host"),
      position: "inline",
      anchor: "html",
      append: "last",
      // Keys typed in the Composer must not reach the page's shortcut handlers.
      isolateEvents: ["keydown", "keyup", "keypress", "input", "beforeinput"],
      onMount(container, shadow, host) {
        setMirrorHost(shadow);
        const root = ReactDOM.createRoot(container);
        root.render(<IslandApp host={host} noKeys={!!site?.noKeys} />);
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    ui.mount();
  },
});

/** How often an open tab looks for the extension having reloaded or updated under it. */
const ORPHAN_POLL_MS = 1000;

/**
 * After the extension reloads or updates, the content script in a tab that
 * was open keeps running with no extension behind it. Nothing tells it so:
 * it has to look. Once it's orphaned, the context is invalidated, and
 * everything registered with it stands down: the Island goes (unmounting it
 * releases its listeners and keys, takes its Marks away and gives the Field
 * its own spellcheck and the site its own checker back). The page is as if
 * Pebble had never been there, until it's reloaded.
 */
function watchOrphaned(ctx: ContentScriptContext) {
  // `isInvalid` is what notices: it reads the extension's id, gone once orphaned.
  const look = () => void ctx.isInvalid;
  ctx.setInterval(look, ORPHAN_POLL_MS);
  // At once when the writer comes back to the page or presses a key, rather than up to a second later.
  for (const type of ["focusin", "keydown", "pointerdown"] as const) {
    window.addEventListener(type, look, { capture: true });
    ctx.onInvalidated(() => window.removeEventListener(type, look, { capture: true }));
  }
}
