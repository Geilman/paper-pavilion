#!/bin/sh
# Drop privileges to PUID:PGID when the container starts as root. Running as a
# non-root user (docker run --user) is left untouched.
set -eu

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

if [ "$(id -u)" = "0" ] && [ "$PUID" != "0" ]; then
  # Only the data directory is owned by the runtime user. The library is left
  # alone on purpose: recursively chowning a large NAS library on every start
  # is slow, and existing files should already belong to PUID:PGID.
  mkdir -p "${DATA_DIR:-/data}"
  chown -R "$PUID:$PGID" "${DATA_DIR:-/data}" 2>/dev/null || true
  # The library is deliberately not chowned recursively by default: a large
  # NAS collection would make every start slow. Set CHOWN_LIBRARY=true once to
  # give the runtime user write access to the library root (needed for page
  # rewrites and the trash directory).
  if [ "${CHOWN_LIBRARY:-false}" = "true" ]; then
    chown "$PUID:$PGID" "${LIBRARY_DIR:-/library}" 2>/dev/null || true
  fi
  export HOME=/tmp
  exec su-exec "$PUID:$PGID" /app/paper-pavilion
fi

exec /app/paper-pavilion
