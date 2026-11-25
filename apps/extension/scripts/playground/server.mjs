import fs from "node:fs";
import http from "node:http";
import path from "node:path";

// Serves the playground page. Started by scripts/playground.mjs, which leaves it running in the background.

export const PORT = Number(process.env.PLAYGROUND_PORT ?? 4178);
/** Answers "is the playground already running?" without guessing from the port alone. */
export const PING = "/__pebble-playground";

const page = path.join(import.meta.dirname, "index.html");

if (import.meta.main) {
  const server = http.createServer((req, res) => {
    if (req.url === PING) return res.end("pebble-playground");
    if (req.url === "/__stop") {
      res.end("stopped");
      return server.close(() => process.exit(0));
    }
    // Read on every request, so edits to the page show on reload.
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(fs.readFileSync(page));
  });
  server.listen(PORT, "127.0.0.1");
}
