#!/usr/bin/env bash
# Calls one tool of demiplane-foundry-mcp as an MCP client, without registering the server
# anywhere. Runs in the same container setup as scripts/mcp-server.sh (same mounts and
# environment: DEMIPLANE_OUT, FOUNDRY_DATA, SF2E_PACKS), the client starting the server.
#   scripts/mcp-call.sh --list
#   scripts/mcp-call.sh demiplane-read-character '{"url":"https://app.demiplane.com/nexus/starfinder2e/character-sheet/<id>"}'
#   scripts/mcp-call.sh demiplane-lookup '{"query":"quick repair","type":"feat"}'
# Exit code 1 when the tool answers with an error.
# Each call starts a new server, so its in-memory record cache does not carry over: to
# answer questions without fetching again, read once with save_record (a path under
# DEMIPLANE_OUT) and pass recordFile afterwards. That file is the player's data: keep it local.
set -euo pipefail
TOOL="${1:?usage: mcp-call.sh <tool> '<json args>' | --list}"
ARGS="${2:-{\}}"
exec "$(dirname "${BASH_SOURCE[0]}")/mcp-server.sh" --call "$TOOL" "$ARGS"
