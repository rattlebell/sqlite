#!/usr/bin/env bash
# Holds the packages against the real sqlite3 of SQLite 3.55.0, the same on a machine and in CI, with no argument:
# builds the test program, then runs the cases of scripts/interop, in which both programs work on the same files in
# turn and at the same time. Each case prints one line; a failure prints what was expected, what came, and the steps
# that lead there. Exit 0 is a pass. It needs x86-64 Linux, since both programs are built for it, with curl and unzip.
#
# sqlite3 comes from sqlite.org once and stays in the cache of the user. While the site does not answer and no copy is
# in the cache, the check fails, since nothing was compared. SQLITE3 names a sqlite3 to take instead, which is held to
# its version alone.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)

version=3.55.0
archive_url=https://sqlite.org/2026/sqlite-tools-linux-x64-3550000.zip
# The SHA3-256 https://sqlite.org/download.html prints for the archive.
archive_hash=e719dd809f30c717a08802d24005ad1d37db02815622c0500ec175342c1b52f8

fail() {
  echo "check-against-sqlite.sh: $1" >&2
  exit 1
}

check_archive() {
  node -e '
    const [path, expected] = process.argv.slice(1);
    const archive = require("node:fs").readFileSync(path);
    const actual = require("node:crypto").createHash("sha3-256").update(archive).digest("hex");
    process.exit(actual === expected ? 0 : 1);
  ' "$1" "$archive_hash"
}

[ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ] ||
  fail "this check needs x86-64 Linux; the run of CI on your pull request gives the verdict"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [ -n "${SQLITE3:-}" ]; then
  # Each case runs in a folder of its own, where a relative path would lead elsewhere.
  sqlite3=$(realpath "$SQLITE3")
else
  cache="${XDG_CACHE_HOME:-$HOME/.cache}/rattlebell-sqlite"
  archive="$cache/$(basename "$archive_url")"
  if [ ! -f "$archive" ]; then
    curl --fail --silent --show-error --location --retry 3 --max-time 120 --output "$work/archive.zip" "$archive_url" ||
      fail "sqlite.org gave no $archive_url: try again later, or name a sqlite3 $version in SQLITE3"
    check_archive "$work/archive.zip" || fail "the SHA3-256 of $archive_url is not $archive_hash"
    mkdir -p "$cache"
    mv "$work/archive.zip" "$archive"
  fi
  # A copy that is damaged or was changed since fails too.
  check_archive "$archive" || fail "the SHA3-256 of $archive is not $archive_hash: delete the file and try again"
  unzip -q "$archive" sqlite3 -d "$work"
  sqlite3="$work/sqlite3"
fi

reported=$("$sqlite3" --version) || fail "$sqlite3 does not run"
[ "${reported%% *}" = "$version" ] || fail "$sqlite3 is version ${reported%% *}, not $version"

. "$root/scripts/test-program.sh"
build_test_program
node "$root/scripts/interop/main.mjs" "$sqlite3" "$test_program"
echo "check-against-sqlite.sh: every case passed"
