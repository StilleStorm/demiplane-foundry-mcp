#!/usr/bin/env bash
# Runs a command in node:22-slim (pinned: scripts/node-image.sh) with this repository mounted (there is no node on the host).
#   scripts/dev.sh npm test
#   scripts/dev.sh npx tsx scripts/generate-index.ts --packs /packs
# Extra mounts: DEV_MOUNTS="-v /path/on/host:/packs:ro" scripts/dev.sh ...
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/node-image.sh
source "$REPO/scripts/node-image.sh"
# shellcheck disable=SC2086
exec docker run --rm -i \
  --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e NPM_CONFIG_UPDATE_NOTIFIER=false \
  -v "$REPO":/app -w /app ${DEV_MOUNTS:-} \
  "$NODE_IMAGE" "$@"
