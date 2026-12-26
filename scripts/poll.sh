#!/usr/bin/env bash
set -euo pipefail
REPO_DIR="/home/bill/src/repograph"
export PATH="/home/bill/.local/bin:/usr/local/bin:/usr/bin:/bin"
mkdir -p /home/bill/.local/state/repograph

# Optional mode argument: hourly (1h base -> 1.5h window), daily (24h base -> 36h window),
# or custom REPOGRAPH_LOOKBACK_HOURS (default 6h base -> 9h effective window).
MODE="${1:-scheduled}"
LOOKBACK_HOURS="${REPOGRAPH_LOOKBACK_HOURS:-}"
case "$MODE" in
  hourly) LOOKBACK_HOURS="${LOOKBACK_HOURS:-1}" ;;
  daily)  LOOKBACK_HOURS="${LOOKBACK_HOURS:-24}" ;;
  *)      LOOKBACK_HOURS="${LOOKBACK_HOURS:-6}" ;;
esac
WORKERS="${REPOGRAPH_CODEMAP_WORKERS:-5}"

uv --directory "$REPO_DIR" run repograph poll \
  --run-graphify \
  --workers "$WORKERS" \
  --lookback-hours "$LOOKBACK_HOURS" \
  >> /home/bill/.local/state/repograph/poll.log 2>&1

uv --directory "$REPO_DIR" run repograph export-ttl \
  >> /home/bill/.local/state/repograph/poll.log 2>&1
