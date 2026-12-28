#!/usr/bin/env bash
# Holds the packages against the real sqlite3 of the SQLite the port follows, the same on a machine and in CI: checks
# that the grammar of sqlite_syntax is the one scripts/write-grammar.sh takes from the source of SQLite, builds the test
# program, runs the cases of scripts/interop, in which both programs work on the same files in turn and at the same
# time, then the public tests of SQLite by scripts/run-public-tests.sh. Each case prints one line; a failure prints what
# was expected, what came, and the steps that lead there. Exit 0 is a pass. It needs x86-64 Linux, since both programs
# are built for it, with curl, unzip, git, a C compiler, and make.
#
# CI gives no argument. --long, the only one, has every file of the public tests run, which takes hours.
#
# The sqlite3 of sqlite.org is the measure of everything but the samples of sqlite_stat4, which it neither writes nor
# reads. The cases about those hold the package to a second sqlite3, which scripts/sampling-sqlite.sh builds.
#
# sqlite3 and the source of SQLite come from sqlite.org as scripts/sqlite-archive.sh says. While the site does not answer
# and no copy is in the cache, the check fails, since nothing was compared. SQLITE3 names a sqlite3 to take instead,
# which is held to its version alone; the source is needed all the same.
set -eu

. "$(dirname "$0")/script-base.sh"
. "$root/scripts/sqlite-archive.sh"
. "$root/scripts/sampling-sqlite.sh"

is_test_platform ||
  fail "this check needs x86-64 Linux; the run of CI on your pull request gives the verdict"

[ "$#" -eq 0 ] || [ "$*" = --long ] || fail "no such argument: $*"

"$root/scripts/write-grammar.sh" --check

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [ -n "${SQLITE3:-}" ]; then
  # Each case runs in a folder of its own, where a relative path would lead elsewhere.
  sqlite3=$(realpath "$SQLITE3")
else
  unpack_sqlite_archive "$sqlite_tools_archive" "$sqlite_tools_hash" "$work" sqlite3
  sqlite3="$work/sqlite3"
fi

reported=$("$sqlite3" --version) || fail "$sqlite3 does not run"
[ "${reported%% *}" = "$sqlite_version" ] || fail "$sqlite3 is version ${reported%% *}, not $sqlite_version"

build_sampling_sqlite "$work"

. "$root/scripts/test-program.sh"
build_test_program

# Within a case the two programs and the process that compares them wait for each other, so each processor gets a share of
# the cases. Each line begins with the number of its share.
share_count=$(nproc)
shares=()
for share in $(seq "$share_count"); do
  (
    set -o pipefail
    node "$root/scripts/interop/main.mjs" "$sqlite3" "$sampling_sqlite3" "$test_program" "$share/$share_count" 2>&1 |
      sed --unbuffered "s/^/[$share] /"
  ) &
  shares+=("$!")
done

has_failed=
for share in "${shares[@]}"; do
  wait "$share" || has_failed=1
done
[ -z "$has_failed" ] || fail "a case failed; its share prints it once more behind its last case"

"$root/scripts/run-public-tests.sh" "$@"
echo "check-against-sqlite.sh: every case passed"
