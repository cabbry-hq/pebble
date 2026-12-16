// Run once, after the first desktop release on GitHub:
//   node apps/desktop/release/bridge-r2.mjs <version>
// Pebble 0.1.0 and 0.1.1 look for updates at downloads.cabbry.com/desktop/latest.json (an R2
// bucket). This copies that GitHub release's latest.json there, so those installs update to it;
// the update reads GitHub from then on. Needs wrangler signed in to Cloudflare (`wrangler login`),
// or CLOUDFLARE_API_TOKEN (R2 edit) and CLOUDFLARE_ACCOUNT_ID.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = "cabbry-hq/pebble";
const BUCKET = "pebble-downloads";
const WRANGLER = "wrangler@4.159.0";

const [version] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("usage: bridge-r2.mjs <version>");

const res = await fetch(`https://github.com/${REPO}/releases/download/desktop-v${version}/latest.json`);
if (!res.ok) throw new Error(`no latest.json in the desktop-v${version} release (${res.status})`);
const latest = await res.json();
if (latest.version !== version) throw new Error(`latest.json says ${latest.version}, not ${version}`);

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pebble-bridge-")), "latest.json");
fs.writeFileSync(file, `${JSON.stringify(latest, null, 2)}\n`);
execFileSync(
  "npx",
  [
    "-y",
    WRANGLER,
    "r2",
    "object",
    "put",
    `${BUCKET}/desktop/latest.json`,
    "--file",
    file,
    "--remote",
    "--content-type",
    "application/json",
    "--cache-control",
    "public, max-age=300",
  ],
  { stdio: "inherit" },
);
console.log(`downloads.cabbry.com now sends 0.1.0 and 0.1.1 installs to ${version} on GitHub`);
