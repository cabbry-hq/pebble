#!/usr/bin/env bash
# Opens one test app inside a probe session, with accessibility on and its
# settings in the session's own folders (never the writer's profiles).
#
#   apps.sh SESSION gte|gedit|writer|code|chrome|firefox|gtk3|gtk4
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
s="${1:?session}"
app="${2:?app}"
dir="$HOME/tools/lp/$s"
log="$dir/$app.log"
page='data:text/html,<title>probe</title><textarea id=t autofocus rows=10 cols=70 style="font:20px sans-serif"></textarea>'

run() { "$here/session.sh" run "$s" env GNOME_ACCESSIBILITY=1 ACCESSIBILITY_ENABLED=1 "$@" >"$log" 2>&1 & }

case "$app" in
gte) run gnome-text-editor --standalone --new-window ;;
gedit) run gedit -s ;;
writer) run soffice --writer --norestore --nologo "-env:UserInstallation=file://$dir/config/lo" ;;
code) run code --new-window --disable-extensions --disable-workspace-trust --password-store=basic \
  --user-data-dir "$dir/config/code" --extensions-dir "$dir/data/code-ext" --force-renderer-accessibility ;;
chrome) run google-chrome --user-data-dir="$dir/config/chrome" --no-first-run --no-default-browser-check \
  --password-store=basic --force-renderer-accessibility --new-window "$page" ;;
firefox) run firefox --no-remote --profile "$dir/config/ff" --new-instance "$page" ;;
gtk3 | gtk4) run python3 "$here/testbox.py" "${app#gtk}" ;;
*) echo "unknown app $app" >&2; exit 1 ;;
esac
echo "started $app in $s (log $log)"
