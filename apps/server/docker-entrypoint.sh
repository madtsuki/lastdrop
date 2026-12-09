#!/bin/sh
# Starts the room server as the unprivileged `node` user. Some hosts mount volumes owned by root, so
# when we start as root we first hand the log folder (and its subfolders) to `node`, then drop privileges.
set -e
LOG_DIR="${LOG_DIR:-/data}"
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$LOG_DIR/matches" "$LOG_DIR/reports"
  # -h: never follow a link someone left in the volume
  chown -h node:node "$LOG_DIR" "$LOG_DIR/matches" "$LOG_DIR/reports" || echo "[entrypoint] could not chown $LOG_DIR; logs may not be saved"
  exec setpriv --reuid=node --regid=node --init-groups -- node /app/server.mjs "$@"
fi
exec node /app/server.mjs "$@"
