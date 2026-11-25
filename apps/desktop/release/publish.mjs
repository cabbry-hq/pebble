// Puts one release of the desktop app on downloads.cabbry.com (the R2 bucket behind it), from the
// files the release job's builds left in one folder:
//   node apps/desktop/release/publish.mjs <folder> <version>
// Needs CLOUDFLARE_API_TOKEN (R2 edit) and CLOUDFLARE_ACCOUNT_ID.
//
// Each version keeps its own folder, never changed again. The fixed names the website links to
// (Pebble-Setup.exe, Pebble.dmg) and latest.json, which installed apps read to find an update,
// go up last, so neither ever names a file that isn't there yet.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const BUCKET = "pebble-downloads";
const ORIGIN = "https://downloads.cabbry.com";
const WRANGLER = "wrangler@4.159.0";
const FOREVER = "public, max-age=31536000, immutable";
const SHORT = "public, max-age=300";

const [folder, version] = process.argv.slice(2);
if (!folder || !/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("usage: publish.mjs <folder> <version>");

const files = fs.readdirSync(folder, { recursive: true }).map((f) => path.join(folder, String(f)));
const one = (test, what) => {
  const found = files.filter((f) => test(path.basename(f)));
  if (found.length !== 1) throw new Error(`expected one ${what}, found ${found.length}`);
  return found[0];
};
const setup = one((f) => f.endsWith("-setup.exe"), "Windows installer");
const dmg = one((f) => f.endsWith(".dmg"), "disk image");
const tarball = one((f) => f.endsWith(".app.tar.gz"), "Mac update");
const signature = (file) =>
  fs.readFileSync(
    one((f) => f === `${path.basename(file)}.sig`, `${file}.sig`),
    "utf8",
  );

function put(key, file, type, cache) {
  execFileSync(
    "npx",
    [
      "-y",
      WRANGLER,
      "r2",
      "object",
      "put",
      `${BUCKET}/${key}`,
      "--file",
      file,
      "--remote",
      "--content-type",
      type,
      "--cache-control",
      cache,
    ],
    { stdio: "inherit" },
  );
  return `${ORIGIN}/${key}`;
}

const dir = `desktop/${version}`;
const exe = "application/vnd.microsoft.portable-executable";
const setupUrl = put(`${dir}/${path.basename(setup)}`, setup, exe, FOREVER);
put(`${dir}/${path.basename(dmg)}`, dmg, "application/x-apple-diskimage", FOREVER);
const tarballUrl = put(`${dir}/Pebble.app.tar.gz`, tarball, "application/gzip", FOREVER);

put("desktop/Pebble-Setup.exe", setup, exe, SHORT);
put("desktop/Pebble.dmg", dmg, "application/x-apple-diskimage", SHORT);

// The universal Mac build serves both kinds of Mac.
const mac = { signature: signature(tarball), url: tarballUrl };
const latest = {
  version,
  notes: process.env.RELEASE_NOTES ?? "",
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": { signature: signature(setup), url: setupUrl },
    "darwin-x86_64": mac,
    "darwin-aarch64": mac,
  },
};
const manifest = path.join(folder, "latest.json");
fs.writeFileSync(manifest, `${JSON.stringify(latest, null, 2)}\n`);
put("desktop/latest.json", manifest, "application/json", SHORT);
console.log(`Pebble ${version} is on ${ORIGIN}/desktop/`);
