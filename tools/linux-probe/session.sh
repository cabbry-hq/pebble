#!/usr/bin/env bash
# Starts a desktop session of its own for the probes, apart from the writer's:
# its own X server or headless GNOME Shell, session bus, accessibility bus,
# runtime and config folders. Nothing in it touches the real session.
#
#   session.sh start x11 NAME       Xvfb + (optional WM=1: gnome-shell --x11)
#   session.sh start wayland NAME   gnome-shell --headless --wayland, Xwayland inside
#   session.sh run NAME CMD...      runs CMD in that session
#   session.sh stop NAME            kills everything the session started
#
# Socket paths can't pass 108 characters, so the session lives in ~/tools/lp/NAME.
set -euo pipefail

ROOT="$HOME/tools/lp"
cmd="${1:?start|run|stop}"
shift

env_of() { echo "$ROOT/$1/env"; }

start_common() {
  local dir="$1"
  rm -rf "$dir"
  mkdir -p "$dir/run" "$dir/config" "$dir/data" "$dir/cache" "$dir/state"
  chmod 700 "$dir/run"
  # A clean environment: only what a desktop app needs, pointing at the session's own folders.
  cat >"$dir/env" <<EOF
export HOME="$HOME"
export USER="$USER"
export PATH="$PATH"
export LANG="${LANG:-C.UTF-8}"
export XDG_RUNTIME_DIR="$dir/run"
export XDG_CONFIG_HOME="$dir/config"
export XDG_DATA_HOME="$dir/data"
export XDG_CACHE_HOME="$dir/cache"
export XDG_STATE_HOME="$dir/state"
export XDG_DATA_DIRS="/usr/local/share:/usr/share"
export NO_AT_BRIDGE=0
export GTK_A11Y=atspi
EOF
}

start_bus() {
  local dir="$1"
  run_in "$dir" dbus-daemon --session --fork --address="unix:path=$dir/run/bus" --print-pid=3 3>"$dir/dbus.pid"
  echo "export DBUS_SESSION_BUS_ADDRESS=unix:path=$dir/run/bus" >>"$dir/env"
  cat "$dir/dbus.pid" >>"$dir/pids"
}

run_in() {
  local dir="$1"
  shift
  env -i bash -c "source '$dir/env'; exec \"\$@\"" bash "$@"
}

case "$cmd" in
start)
  kind="${1:?x11|wayland}"
  name="${2:?name}"
  dir="$ROOT/$name"
  start_common "$dir"
  case "$kind" in
  x11)
    num="${DISPLAY_NUM:-91}"
    echo "export DISPLAY=:$num" >>"$dir/env"
    echo "export XDG_SESSION_TYPE=x11" >>"$dir/env"
    echo "export GDK_BACKEND=x11" >>"$dir/env"
    Xvfb ":$num" -screen 0 "${SIZE:-1920x1080x24}" -nolisten tcp -ac +extension RECORD +extension XInputExtension \
      >"$dir/xvfb.log" 2>&1 &
    echo $! >>"$dir/pids"
    for _ in $(seq 50); do [ -e "/tmp/.X11-unix/X$num" ] && break; sleep 0.1; done
    start_bus "$dir"
    if [ "${WM:-0}" = 1 ]; then
      run_in "$dir" gnome-shell --x11 --replace >"$dir/shell.log" 2>&1 &
      echo $! >>"$dir/pids"
      sleep 4
    fi
    ;;
  wayland)
    echo "export WAYLAND_DISPLAY=lp-$name" >>"$dir/env"
    echo "export XDG_SESSION_TYPE=wayland" >>"$dir/env"
    start_bus "$dir"
    # GNOME's own Shell, headless: Mutter is its compositor, Xwayland starts inside it.
    run_in "$dir" gnome-shell --headless --wayland --wayland-display "lp-$name" \
      --virtual-monitor "${SIZE:-1920x1080}" >"$dir/shell.log" 2>&1 &
    echo $! >>"$dir/pids"
    for _ in $(seq 100); do [ -e "$dir/run/lp-$name" ] && break; sleep 0.1; done
    sleep 3
    # Mutter starts Xwayland on demand and says which display it took.
    xd=$(grep -o 'Using public X11 display :[0-9]*' "$dir/shell.log" | tail -1 | grep -o ':[0-9]*' || true)
    [ -n "$xd" ] && echo "export DISPLAY=$xd" >>"$dir/env"
    ;;
  esac
  echo "session $name ($kind) in $dir"
  ;;
run)
  name="${1:?name}"
  shift
  run_in "$ROOT/$name" "$@"
  ;;
stop)
  name="${1:?name}"
  dir="$ROOT/$name"
  [ -f "$dir/pids" ] || exit 0
  # Everything started inside the session carries its runtime folder in its environment.
  for pid in $(pgrep -u "$USER" .); do
    if { tr '\0' '\n' <"/proc/$pid/environ"; } 2>/dev/null | grep -qx "XDG_RUNTIME_DIR=$dir/run"; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  xargs -r kill <"$dir/pids" 2>/dev/null || true
  sleep 1
  for pid in $(pgrep -u "$USER" .); do
    if { tr '\0' '\n' <"/proc/$pid/environ"; } 2>/dev/null | grep -qx "XDG_RUNTIME_DIR=$dir/run"; then
      kill -9 "$pid" 2>/dev/null || true
    fi
  done
  xargs -r kill -9 <"$dir/pids" 2>/dev/null || true
  rm -f "$dir/pids"
  echo "stopped $name"
  ;;
esac
