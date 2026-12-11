# The node image the launchers run, pinned by digest (the multi-platform index of
# node:22-slim), so a moved tag never changes what runs. Sourced by dev.sh and mcp-server.sh.
# To update: docker pull node:22-slim
#            docker image inspect node:22-slim --format '{{index .RepoDigests 0}}'
# then put the new sha256 here, run the full check (README, Development) and commit.
# NODE_IMAGE in the environment overrides it.
NODE_IMAGE="${NODE_IMAGE:-node:22-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb}"
