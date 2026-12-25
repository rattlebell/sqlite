#!/usr/bin/env bash
# Runs the public tests of SQLite through the package sqlite, the same on a machine and in CI: the files of
# sqllogictest, and the blocks of the test/*.test files of SQLite that need nothing but SQL. It prints a line for each
# file and what passed, failed, is unsupported, or was left out, with the reason.
#
# scripts/public-tests/known-failures/ lists the records that are known to fail, in a file for each package. A failure
# that is not there fails the run, and so does an entry that no longer fails, so the list only shrinks. What the package
# refuses as unsupported is counted and is no failure.
#
#   scripts/run-public-tests.sh            the selection of each run, a few minutes
#   scripts/run-public-tests.sh --long     every file of sqllogictest, hours; the first time it fetches 1 GB
#   scripts/run-public-tests.sh --renew    writes the lists anew from this run, with or without --long
#   scripts/run-public-tests.sh --sqlite3 <path>
#                                          runs them through that sqlite3 in the place of the package, which passes each
#                                          one where the readers of the files are right
#
# --only <text> takes the files whose name holds the text, and --programs <count> bounds the programs at once, which are
# otherwise one for each core, up to 4. It needs x86-64 Linux with curl, unzip, git, and a C compiler. A run of CI never
# writes the lists.
set -eu

. "$(dirname "$0")/script-base.sh"
. "$root/scripts/sqlite-archive.sh"
. "$root/scripts/public-tests/sqllogictest-mirror.sh"

[ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ] ||
  fail "the test program is built for x86-64 Linux; the run of CI on your pull request gives the verdict"

selection=short
for option in "$@"; do
  case "$option" in
    --long) selection=long ;;
    --renew) [ -z "${CI:-}" ] || fail "a run of CI does not write the lists of known failures" ;;
  esac
done

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

fetch_sqllogictest_mirror "$selection"
unpack_sqlite_archive "$sqlite_source_archive" "$sqlite_source_hash" "$work" "$sqlite_source_folder/test/*.test"

. "$root/scripts/test-program.sh"
build_test_program

node "$root/scripts/public-tests/main.mjs" --mirror "$sqllogictest_folder/test" \
  --sqlite-tests "$work/$sqlite_source_folder/test" --test-program "$test_program" "$@"
