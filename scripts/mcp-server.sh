#!/usr/bin/env bash
# Starts demiplane-foundry-mcp over stdio in docker (node:22-slim, pinned in
# scripts/node-image.sh; no node needed on the
# host). Register it with an MCP client, e.g.:
#   claude mcp add demiplane -- /abs/path/to/scripts/mcp-server.sh
#
# The repository is mounted read-only (build it first: scripts/dev.sh npm ci && scripts/dev.sh npm run build).
# Files the tools write (plans, portraits) can only go to DEMIPLANE_OUT (default
# ~/demiplane-out), mounted read-write at the same path as on the host, so the paths the
# tools return are host paths. Optional: FOUNDRY_DATA (the folder holding Foundry's Data/)
# is mounted read-write at its host path too, so a portrait can go straight into Data/.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/node-image.sh
source "$REPO/scripts/node-image.sh"
OUT="${DEMIPLANE_OUT:-$HOME/demiplane-out}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
EXTRA=()
if [[ -n "${FOUNDRY_DATA:-}" ]]; then
  FOUNDRY_DATA="$(cd "$FOUNDRY_DATA" && pwd)"
  EXTRA+=(-v "$FOUNDRY_DATA":"$FOUNDRY_DATA" -e FOUNDRY_DATA="$FOUNDRY_DATA")
fi
[[ -n "${SF2E_PACKS:-}" ]] && EXTRA+=(-v "$SF2E_PACKS":/sf2e-packs:ro -e SF2E_PACKS=/sf2e-packs)
# scripts/mcp-call.sh runs its client the same way (--call): one container, same mounts.
COMMAND=(node dist/src/index.js)
if [[ "${1:-}" == "--call" ]]; then
  COMMAND=(node scripts/mcp-call.mjs)
  EXTRA+=(-e TOOL="$2" -e ARGS="$3")
fi
if [[ ! -f "$REPO/dist/src/index.js" ]]; then
  echo "Not built: run scripts/dev.sh npm ci && scripts/dev.sh npm run build" >&2
  exit 1
fi
exec docker run -i --rm \
  --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$REPO":/app:ro -w /app \
  -v "$OUT":"$OUT" -e DEMIPLANE_OUT="$OUT" \
  ${EXTRA[@]+"${EXTRA[@]}"} \
  "$NODE_IMAGE" "${COMMAND[@]}"
