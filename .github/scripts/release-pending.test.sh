#!/usr/bin/env sh
# Scenario test for release-pending.sh against scratch git remotes.
# Usage: sh .github/scripts/release-pending.test.sh
# (CI runs it in the Release workflow's verify job.)
set -u
script="$(cd "$(dirname "$0")" && pwd)/release-pending.sh"
[ -f "$script" ] || { echo "release-pending.sh not found next to $0"; exit 1; }
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
fail=0

expect() { # <label> <expected release value, or "error">
  out=$(sh "$script" 2>"$root/stderr"); code=$?
  if [ "$2" = error ]; then
    # Must be the script's own refusal, not any crash.
    if [ $code -ne 0 ] && grep -q 'git ls-remote failed' "$root/stderr"; then
      echo "PASS $1 (exit $code)"
    else
      echo "FAIL $1: exit $code, stdout: $out, stderr: $(cat "$root/stderr")"; fail=1
    fi
    return
  fi
  got=$(printf '%s\n' "$out" | sed -n 's/^release=//p')
  if [ $code -eq 0 ] && [ "$got" = "$2" ]; then
    echo "PASS $1 (release=$got)"
  else
    echo "FAIL $1: exit $code, stdout: $out, stderr: $(cat "$root/stderr")"; fail=1
  fi
}

git init -q --bare "$root/origin.git"
git init -q -b main "$root/work"
cd "$root/work"
git config user.email t@example.com; git config user.name t
git remote add origin "$root/origin.git"
setv() { printf '{"name":"x","version":"%s"}\n' "$1" > package.json; }
commit() { echo "$1" >> log.txt; git add -A; git commit -q -m "$1"; }

setv 0.1.0; commit "initial"
expect "first release, nothing on origin" true

git push -q origin main; git tag -a v0.1.0 -m v0.1.0; git push -q origin v0.1.0
commit "feature without bump"
expect "released version, later commit without bump" false

setv 0.1.1; commit "bump to 0.1.1"
commit "another commit after the bump"
commit "and one more"
expect "bump buried under two later commits in one push" true

git tag -a v0.1.1 -m v0.1.1; git push -q origin v0.1.1
expect "after tagging 0.1.1" false

setv 0.2.0; commit "bump to 0.2.0 (release failed, no tag)"
commit "unrelated fix pushed later"
expect "failed release retried by a later push" true

git remote set-url origin "$root/missing.git"
expect "origin unreachable is an error, not a release" error

exit $fail
