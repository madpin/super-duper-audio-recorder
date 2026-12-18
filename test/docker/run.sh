#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
worktree=$(pwd -P)
worktree_id=$(printf '%s' "$worktree" | cksum | cut -d ' ' -f1)
cache="sdar-test-${worktree_id}-amd64"
image="sdar-test:${worktree_id}-amd64"

docker build --platform linux/amd64 --tag "$image" test/docker
mkdir -p node_modules .obsidian-cache
exec docker run --rm --init --platform linux/amd64 --shm-size=512m \
    --env "HOST_UID=$(id -u)" --env "HOST_GID=$(id -g)" \
    --mount "type=bind,source=$worktree,target=/workspace" \
    --mount "type=volume,source=$cache-node-modules,target=/workspace/node_modules,volume-nocopy" \
    --mount "type=volume,source=$cache-obsidian-cache,target=/workspace/.obsidian-cache,volume-nocopy" \
    "$image" "$@"
