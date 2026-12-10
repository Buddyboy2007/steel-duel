#!/usr/bin/env bash
# Steel Duel desktop launcher.  launch.sh [menu|auto]
# Starts the local server (port 8780) if it is not already up, then opens the game in its own
# app window (no browser tabs or address bar). The server keeps running after the window closes,
# so the OBS overlay stays fed; it logs to ~/.local/share/steel-duel/serve.log.
set -u
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT=8780
MODE="${1:-menu}"
DATA="$HOME/.local/share/steel-duel"
mkdir -p "$DATA"

up() { curl -fsS -o /dev/null "http://127.0.0.1:$PORT/web/menu.html"; }
if ! up; then
  # a stale server from an older build answers on the port but may not serve the menu
  if ss -ltn "sport = :$PORT" | grep -q LISTEN; then pkill -f "node scripts/serve.js" ; sleep 0.5; fi
  (cd "$DIR" && nohup node scripts/serve.js >>"$DATA/serve.log" 2>&1 &)
  for _ in $(seq 1 50); do up && break; sleep 0.1; done
fi
if ! up; then
  notify-send -i "$DIR/web/icon.svg" "Steel Duel" "The game server would not start. See $DATA/serve.log" 2>/dev/null
  exit 1
fi

case "$MODE" in
  auto) URL="http://localhost:$PORT/web/index.html?auto=1&practice=0" ;;
  *)    URL="http://localhost:$PORT/web/menu.html" ;;
esac

BROWSER="$(command -v google-chrome-stable || command -v brave || true)"
if [ -n "$BROWSER" ]; then
  exec "$BROWSER" --app="$URL" --class=SteelDuel --user-data-dir="$DATA/chrome" --start-maximized \
    --no-first-run --no-default-browser-check --autoplay-policy=no-user-gesture-required \
    --use-angle=gl --ignore-gpu-blocklist \
    --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding
  # OpenGL ANGLE on this NVIDIA card: ~1 ms frames, 3 ms worst; the Vulkan path measured 15 ms p95 with 48 ms hitches
else
  exec xdg-open "$URL"
fi
