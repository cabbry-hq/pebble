import { spawn } from "node:child_process";
import path from "node:path";
import { PING, PORT } from "./playground/server.mjs";

// `pnpm playground`: start the test page if it isn't running yet, then open it in the browser.
// `pnpm playground stop`: stop it.

const url = `http://localhost:${PORT}/`;

const running = async () => {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}${PING}`, { signal: AbortSignal.timeout(500) });
    return (await res.text()) === "pebble-playground";
  } catch {
    return false;
  }
};

if (process.argv[2] === "stop") {
  if (await running()) await fetch(`http://127.0.0.1:${PORT}/__stop`).catch(() => {});
  console.log("Playground stopped.");
  process.exit(0);
}

if (!(await running())) {
  const server = spawn(process.execPath, [path.join(import.meta.dirname, "playground/server.mjs")], {
    detached: true,
    stdio: "ignore",
  });
  server.unref();
  for (let i = 0; i < 40 && !(await running()); i++) await new Promise((r) => setTimeout(r, 100));
  if (!(await running())) {
    console.error(`The playground didn't start: is port ${PORT} taken? Set PLAYGROUND_PORT to use another.`);
    process.exit(1);
  }
}

const opener = { darwin: "open", win32: "explorer" }[process.platform] ?? "xdg-open";
spawn(opener, [url], { detached: true, stdio: "ignore" }).unref();
console.log(`Playground: ${url}`);
