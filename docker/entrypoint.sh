#!/bin/sh
# Container entrypoint: make the data directory usable, then run the app
# without root.
#
# Started as root (the default): the app runs as PUID:PGID (default 1000:1000,
# the usual first user on a Linux host). Anything in the data directory not
# owned by that user is handed over to it first, so bind mounts and volumes
# work whoever created them, and files on the host belong to PUID:PGID.
#
# Started as another user (compose `user:` / `docker run --user`): nothing is
# changed; the app itself checks on startup that the directory is writable and
# exits with an explanation if it is not.
set -eu

data_dir="${DATA_DIR:-/app/data}"

if [ "$(id -u)" != "0" ]; then
  exec "$@"
fi

uid="${PUID:-1000}"
gid="${PGID:-1000}"
case "$uid$gid" in
  *[!0-9]*) echo "PUID and PGID must be numeric ids, got PUID=$uid PGID=$gid" >&2; exit 1 ;;
esac
if [ "$uid" = "0" ]; then
  echo "PUID=0 would run the app as root; use a non-root id" >&2
  exit 1
fi

mkdir -p "$data_dir"
if ! find "$data_dir" \( ! -user "$uid" -o ! -group "$gid" \) -exec chown "$uid:$gid" {} + 2>/dev/null; then
  # Some mounts refuse chown (NFS with root_squash, some host filesystems).
  # Carry on: the app reports a clear error if it really cannot write.
  echo "Warning: could not give $data_dir to $uid:$gid" >&2
fi

exec su-exec "$uid:$gid" "$@"
