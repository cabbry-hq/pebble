#!/usr/bin/env bash
# Renames Pebble's .deb from `pebble` to `cabbry-pebble`, in place, and signs it again for the updater.
#
# Tauri names the package after productName, and Ubuntu's archive already has a `pebble` (an ACME test
# server, 2.6.0). Being the higher version, it replaced Pebble on the next unattended upgrade. Tauri has
# no setting for the package's name, so the built package is opened and its control file changed. The
# file's name stays as Tauri wrote it, which publish.mjs and latest.json rely on.
#
# Usage: deb-name.sh <file.deb>. With TAURI_SIGNING_PRIVATE_KEY set, <file.deb>.sig is written again.
set -euo pipefail

deb="$1"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

dpkg-deb -R "$deb" "$work/root"
control="$work/root/DEBIAN/control"
grep -q '^Package: pebble$' "$control" || { echo "deb-name: $deb isn't the package pebble" >&2; exit 1; }
sed -i 's/^Package: pebble$/Package: cabbry-pebble/' "$control"
# Takes over from Pebble 0.1.5 and older, installed as `pebble`: dpkg removes it and keeps its files.
# The version bound leaves Ubuntu's pebble (2.6.0 and on) alone.
printf 'Conflicts: pebble (<< 1.0)\nReplaces: pebble (<< 1.0)\n' >> "$control"

# xz, not this dpkg's default zstd, which Debian's dpkg reads only from Debian 12 on.
dpkg-deb --root-owner-group -Zxz -b "$work/root" "$work/out.deb" > /dev/null
mv "$work/out.deb" "$deb"

if [ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
	rm -f "$deb.sig"
	# As `tauri build` signs: the version inside the signature, for updaters that check it.
	pnpm -s tauri signer sign --app-version "$(dpkg-deb -f "$deb" Version)" "$deb" > /dev/null
	[ -s "$deb.sig" ] || { echo "deb-name: no signature for $deb" >&2; exit 1; }
fi
echo "deb-name: $(dpkg-deb -f "$deb" Package) $(dpkg-deb -f "$deb" Version) in $deb"
