#!/bin/bash
# Makes an MP4 (H.264 + AAC, 1280x720, 30 fps) of a recorded run, with the voice and the music.
#
#   proto/tools/make-run-video.sh <run-log.json> [out.mp4]
#
# The run log is what "Record this run" saves in proto/recordings/. The video is written next to
# the log (same name, .mp4) unless a second argument is given. Countdown + the whole run + 5 s of
# the results screen, about 15 MB a minute (small enough for WhatsApp). Needs nothing new: node, Google Chrome (run headless), swift and afconvert.
# It starts its own throwaway servers on 127.0.0.1 ports 8095/8096 and stops them again;
# the live servers are not touched. The video shows the children's names: keep it private.
set -euo pipefail
LOG="${1:?usage: make-run-video.sh <run-log.json> [out.mp4]}"
[ -f "$LOG" ] || { echo "no such run log: $LOG"; exit 2; }
LOG="$(cd "$(dirname "$LOG")" && pwd)/$(basename "$LOG")"
OUT="${2:-${LOG%.json}.mp4}"
HERE="$(cd "$(dirname "$0")" && pwd)"
PORT="${RUN_VIDEO_PORT:-8095}"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
[ -x "$CHROME" ] || { echo "Google Chrome is not installed at $CHROME"; exit 2; }
WORK="$(mktemp -d "${TMPDIR:-/tmp}/runplay-video.XXXXXX")"
mkdir -p "$WORK/frames" "$WORK/chrome"
SRV=""; CHR=""
cleanup() { [ -n "$CHR" ] && kill "$CHR" 2>/dev/null || true; [ -n "$SRV" ] && kill "$SRV" 2>/dev/null || true; rm -rf "$WORK"; }
trap cleanup EXIT
T0=$(date +%s)

node "$HERE/run-video-server.js" "$LOG" "$WORK/frames" "$PORT" > "$WORK/server.log" 2>&1 &
SRV=$!
for i in $(seq 1 40); do curl -s -o /dev/null "http://127.0.0.1:$PORT/tools/run-video.html" && break; sleep 0.25; done
for i in $(seq 1 40); do curl -s -o /dev/null "http://127.0.0.1:$PORT/api/info" && break; sleep 0.25; done

echo "drawing the run (headless Chrome)..."
"$CHROME" --headless=new --no-first-run --no-default-browser-check --disable-extensions --mute-audio \
  --disable-background-timer-throttling --disable-renderer-backgrounding --autoplay-policy=no-user-gesture-required \
  --user-data-dir="$WORK/chrome" --window-size=1280,800 "http://127.0.0.1:$PORT/tools/run-video.html" > "$WORK/chrome.log" 2>&1 &
CHR=$!
for i in $(seq 1 1200); do
  [ -f "$WORK/frames/done.json" ] && break
  kill -0 "$CHR" 2>/dev/null || { echo "Chrome stopped early"; tail -5 "$WORK/chrome.log"; exit 1; }
  sleep 0.5
done
[ -f "$WORK/frames/done.json" ] || { echo "timed out drawing the run"; exit 1; }
cat "$WORK/frames/done.json"; echo
grep -q '"ok":true' "$WORK/frames/done.json" || exit 1
kill "$CHR" 2>/dev/null || true; CHR=""

echo "encoding..."
afconvert -f m4af -d aac -b 128000 "$WORK/frames/audio.wav" "$WORK/audio.m4a"
swiftc -O -o "$WORK/mux" "$HERE/run-video-mux.swift" 2> "$WORK/swiftc.log" || { cat "$WORK/swiftc.log"; exit 1; }
"$WORK/mux" "$WORK/frames" 30 "$WORK/audio.m4a" "$OUT"
echo "took $(( $(date +%s) - T0 )) s"
