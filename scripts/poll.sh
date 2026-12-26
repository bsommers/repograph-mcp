#!/usr/bin/env bash
set -euo pipefail
REPO_DIR="/home/bill/src/repograph"
export PATH="/home/bill/.local/bin:/usr/local/bin:/usr/bin:/bin"
mkdir -p /home/bill/.local/state/repograph
uv --directory "$REPO_DIR" run repograph poll --run-graphify >> /home/bill/.local/state/repograph/poll.log 2>&1
uv --directory "$REPO_DIR" run repograph export-ttl >> /home/bill/.local/state/repograph/poll.log 2>&1
