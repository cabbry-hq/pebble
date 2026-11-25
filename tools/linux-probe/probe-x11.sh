#!/usr/bin/env bash
# In an X11 probe session: types the sample into the focused app with xdotool,
# reads the box with linux-probe, and draws the rectangles over a screenshot.
#   probe-x11.sh SESSION LABEL
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
s="$1"; label="$2"
out="$HOME/tools/lp/out"; mkdir -p "$out"
r() { "$here/session.sh" run "$s" "$@"; }
r xdotool type --delay 30 "Helo wrold this is a tset"
r xdotool key Left Left
sleep 0.7
r "$here/target/release/linux-probe" read | tee "$out/$label.json"
geo=$(r bash -c 'xdotool getwindowgeometry "$(xdotool getactivewindow)"' | tr '\n' ' ')
echo "active window: $geo"

r bash -c "ffmpeg -loglevel error -y -f x11grab -video_size 1920x1080 -i \$DISPLAY -frames:v 1 '$out/$label.png'"
python3 "$here/draw.py" "$out/$label.png" "$out/$label.json" "$out/$label-screen.png" >/dev/null
python3 "$here/draw.py" "$out/$label.png" "$out/$label.json" "$out/$label-window.png" --window >/dev/null
