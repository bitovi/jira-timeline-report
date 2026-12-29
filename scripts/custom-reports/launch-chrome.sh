#!/usr/bin/env bash
# Launches a Chrome that custom-report tooling can drive over CDP (spec/045-vibe-coded-reports).
# Log in to Jira in it once; the profile keeps the session. Separate from Playwright MCP's profile,
# which locks its own browser.
#
# Usage: scripts/custom-reports/launch-chrome.sh [url]
# Env:   CHROME_DEBUG_PORT (default 9333), CHROME_PROFILE_DIR (default ~/.cache/jtr-custom-reports-chrome)
set -euo pipefail

PORT="${CHROME_DEBUG_PORT:-9333}"
PROFILE="${CHROME_PROFILE_DIR:-$HOME/.cache/jtr-custom-reports-chrome}"
URL="${1:-http://localhost:5173/}"
CHROME="${CHROME_BIN:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

if curl -fs "http://127.0.0.1:${PORT}/json/version" >/dev/null 2>&1; then
  echo "Chrome is already listening on port ${PORT}."
  exit 0
fi

mkdir -p "$PROFILE"
"$CHROME" --user-data-dir="$PROFILE" --remote-debugging-port="$PORT" \
  --no-first-run --no-default-browser-check "$URL" >/dev/null 2>&1 &

for _ in $(seq 1 30); do
  if curl -fs "http://127.0.0.1:${PORT}/json/version" >/dev/null 2>&1; then
    echo "Chrome is listening on port ${PORT} (profile: ${PROFILE})."
    exit 0
  fi
  sleep 0.5
done

echo "Chrome did not open port ${PORT}." >&2
exit 1
