#!/usr/bin/env bash
set -euo pipefail

if [[ $(id -u) == 0 && ${HOST_UID:-0} != 0 ]]; then
    chown "$HOST_UID:${HOST_GID:-$HOST_UID}" node_modules .obsidian-cache
    export HOME
    HOME=$(mktemp -d)
    chown "$HOST_UID:${HOST_GID:-$HOST_UID}" "$HOME"
    exec setpriv --reuid "$HOST_UID" --regid "${HOST_GID:-$HOST_UID}" --clear-groups "$0" "$@"
fi

# npm ci clears node_modules, so keep the lock on the other volume.
exec 9>.obsidian-cache/docker.lock
flock 9
dependency_hash=$(sha256sum package-lock.json .npmrc "$(command -v node)" | sha256sum | cut -d ' ' -f1)
marker=node_modules/.sdar-docker-dependencies
if [[ ! -f $marker || $(cat "$marker") != "$dependency_hash" ]]; then
    rm -f "$marker"
    npm ci
    printf '%s\n' "$dependency_hash" >"$marker"
fi

exec xvfb-run -a -s '-screen 0 1440x1000x24 +extension GLX -noreset' bash -ec '
    # The default autostart resets rules asynchronously.
    herbstluftwm --autostart /bin/true &
    wm_pid=$!
    cleanup() {
        kill "$wm_pid" 2>/dev/null || true
        wait "$wm_pid" 2>/dev/null || true
    }
    trap cleanup EXIT
    for attempt in {1..50}; do
        if herbstclient floating on 2>/dev/null; then break; fi
        sleep 0.1
    done
    herbstclient rule class=Obsidian floating=on focus=on
    npm "$@"
' bash "$@"
