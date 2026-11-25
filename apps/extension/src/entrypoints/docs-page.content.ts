import { installDocsBridge } from "@/lib/docs/page-world";

/**
 * Pebble's script in the Google Docs page's own world, there before Docs
 * starts: it asks Docs to say where it draws its text and answers the content
 * script's questions about the document (see src/lib/docs/ in the shared
 * package). It runs whether or not Pebble is on for the site: by the time the
 * settings could be read, Docs has started.
 */
export default defineContentScript({
  matches: ["https://docs.google.com/document/*"],
  runAt: "document_start",
  world: "MAIN",
  main() {
    installDocsBridge(ownId());
  },
});

/** The extension's id. The page's world has no extension API to ask, so it's read from this script's own address. */
function ownId(): string {
  const from = /(chrome|moz)-extension:\/\/([^/]+)\//.exec(new Error().stack ?? "");
  if (!from) return "pebble";
  // Firefox's address is a number made up for each install; the add-on's id is the one in its manifest (wxt.config.ts).
  return from[1] === "moz" ? "pebble@cabbry.com" : from[2];
}
