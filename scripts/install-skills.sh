#!/usr/bin/env bash
set -euo pipefail
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGET_DIR="${1:-$HOME/.agents/skills}"
mkdir -p "$TARGET_DIR"
for skill_dir in "$REPO_DIR"/skills/*; do
  [ -d "$skill_dir" ] || continue
  name="$(basename "$skill_dir")"
  ln -sfn "$skill_dir" "$TARGET_DIR/$name"
  echo "Linked $TARGET_DIR/$name -> $skill_dir"
done
