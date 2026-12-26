#!/usr/bin/env bash
set -euo pipefail
BASE_URL="${REPOGRAPH_WEB_URL:-http://127.0.0.1:8799}"
cmd="${1:-stats}"
shift || true

case "$cmd" in
  health)
    curl -sf "$BASE_URL/api/status" | jq '{totals, last_run: (.recent_runs[0] // null)}'
    ;;
  stats)
    curl -sf "$BASE_URL/api/status" | jq '.totals'
    ;;
  repos)
    q="${1:-}"
    curl -sfG "$BASE_URL/api/repos" --data-urlencode "search=$q" --data-urlencode "limit=25" | jq '[.[] | {name, slug, primary_language, branch, graphs, total_nodes}]'
    ;;
  deps)
    repo="${1:?usage: repograph-quick.sh deps <repo> [min_evidence_level]}"
    lvl="${2:-mention}"
    curl -sfG "$BASE_URL/api/dependencies/$repo" --data-urlencode "min_evidence_level=$lvl" | jq
    ;;
  symbol)
    q="${1:?usage: repograph-quick.sh symbol <query>}"
    curl -sfG "$BASE_URL/api/symbols" --data-urlencode "q=$q" --data-urlencode "limit=25" | jq
    ;;
  ont)
    q="${1:?usage: repograph-quick.sh ont <query>}"
    curl -sfG "$BASE_URL/api/ontologies/search" --data-urlencode "q=$q" --data-urlencode "limit=25" | jq
    ;;
  *)
    echo "Usage: $0 {health|stats|repos [q]|deps <repo> [level]|symbol <q>|ont <q>}" >&2
    exit 1
    ;;
esac
