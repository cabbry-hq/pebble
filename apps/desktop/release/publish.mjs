// Puts one release of the desktop app on GitHub Releases, from the files the release job's builds
// left in one folder:
//   node apps/desktop/release/publish.mjs <folder> <version>
// Needs GH_TOKEN (contents: write) and GITHUB_REPOSITORY, both set in the release job.
//
// The release is made as a draft, filled, then published, so neither latest.json (what installed
// apps read to find an update) nor the fixed names the website links to (Pebble-Setup.exe,
// Pebble.dmg, Pebble.AppImage, Pebble.deb) ever name a file that isn't there yet. Both are reached through
// releases/latest/download/, which follows GitHub's "latest" release: mark only desktop releases
// as latest.
//
// The release job tags desktop-v<version> on the commit built before this runs (--verify-tag).
// A draft left by a run that failed here is deleted first; a published release is never touched.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [folder, version] = process.argv.slice(2);
if (!folder || !/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("usage: publish.mjs <folder> <version>");
const repo = process.env.GITHUB_REPOSITORY;
if (!repo) throw new Error("GITHUB_REPOSITORY isn't set");
const tag = `desktop-v${version}`;

const files = fs.readdirSync(folder, { recursive: true }).map((f) => path.join(folder, String(f)));
const one = (test, what) => {
  const found = files.filter((f) => test(path.basename(f)));
  if (found.length !== 1) throw new Error(`expected one ${what}, found ${found.length}`);
  return found[0];
};
const setup = one((f) => f.endsWith("-setup.exe"), "Windows installer");
const dmg = one((f) => f.endsWith(".dmg"), "disk image");
const tarball = one((f) => f.endsWith(".app.tar.gz"), "Mac update");
const appImage = one((f) => f.endsWith(".AppImage"), "AppImage");
const deb = one((f) => f.endsWith(".deb"), "Debian package");
const signature = (file) =>
  fs.readFileSync(
    one((f) => f === `${path.basename(file)}.sig`, `${file}.sig`),
    "utf8",
  );

// Every asset under the name it's published as.
const out = fs.mkdtempSync(path.join(os.tmpdir(), "pebble-release-"));
const asset = (file, name) => {
  fs.copyFileSync(file, path.join(out, name));
  return name;
};
const url = (name) => `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(name)}`;

const setupName = asset(setup, path.basename(setup));
asset(dmg, path.basename(dmg));
const tarballName = asset(tarball, "Pebble.app.tar.gz");
const appImageName = asset(appImage, path.basename(appImage));
const debName = asset(deb, path.basename(deb));
asset(setup, "Pebble-Setup.exe");
asset(dmg, "Pebble.dmg");
asset(appImage, "Pebble.AppImage");
asset(deb, "Pebble.deb");

// The universal Mac build serves both kinds of Mac.
const mac = { signature: signature(tarball), url: url(tarballName) };
// Linux updates the way Pebble was installed: an AppImage rewrites itself, a .deb installs the new
// package (asking for the password). The updater looks for linux-x86_64-<installer> first.
const linuxAppImage = { signature: signature(appImage), url: url(appImageName) };
const latest = {
  version,
  notes: process.env.RELEASE_NOTES ?? "",
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": { signature: signature(setup), url: url(setupName) },
    "darwin-x86_64": mac,
    "darwin-aarch64": mac,
    "linux-x86_64": linuxAppImage,
    "linux-x86_64-appimage": linuxAppImage,
    "linux-x86_64-deb": { signature: signature(deb), url: url(debName) },
  },
};
fs.writeFileSync(path.join(out, "latest.json"), `${JSON.stringify(latest, null, 2)}\n`);

const gh = (...args) => execFileSync("gh", ["release", ...args, "--repo", repo], { stdio: "inherit" });
const ours = JSON.parse(
  execFileSync("gh", ["release", "list", "--repo", repo, "--json", "tagName,isDraft", "--limit", "200"], {
    encoding: "utf8",
  }),
).filter((r) => r.tagName === tag);
if (ours.some((r) => !r.isDraft)) throw new Error(`${tag} is published already`);
// Each draft is found by its tag, one at a time.
for (let i = 0; i < ours.length; i++) gh("delete", tag, "--yes");
const notes = process.env.RELEASE_NOTES || `Pebble for Windows, Mac and Linux, version ${version}.`;
const assets = fs.readdirSync(out).map((f) => path.join(out, f));
gh("create", tag, "--draft", "--verify-tag", "--title", `Pebble for desktop ${version}`, "--notes", notes, ...assets);
gh("edit", tag, "--draft=false", "--latest");
console.log(`Pebble ${version} is on https://github.com/${repo}/releases/tag/${tag}`);
