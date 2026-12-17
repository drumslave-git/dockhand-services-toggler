#!/usr/bin/env sh
# Decides whether the package.json version still needs a release.
#
# The reference is the set of release tags on the remote, not the previous
# commit: version X.Y.Z is released when tag vX.Y.Z exists on origin. This holds
# for any number of commits per push, for re-runs, and for a release that failed
# before tagging.
#
# Prints `version=<X.Y.Z>` and `release=true|false` (GitHub output format) on
# stdout, a human explanation on stderr. Fails when origin cannot be queried,
# so a network or auth error never passes for "tag missing".
set -eu

version=$(node -p "require('./package.json').version")
echo "version=$version"

set +e
git ls-remote --exit-code --tags origin "refs/tags/v$version" >/dev/null
status=$?
set -e

case "$status" in
  0)
    echo "Tag v$version exists on origin: nothing to release." >&2
    echo "release=false"
    ;;
  2)
    echo "No tag v$version on origin: release will run." >&2
    echo "release=true"
    ;;
  *)
    echo "git ls-remote failed with exit code $status: cannot tell whether v$version is released." >&2
    exit "$status"
    ;;
esac
