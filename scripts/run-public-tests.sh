#!/usr/bin/env bash
# Runs the public tests of SQLite through the package sqlite, the same on a machine and in CI: the files of
# sqllogictest, and the blocks of the test/*.test files of SQLite that need nothing but SQL. It prints a line for each
# file and what passed, failed, is unsupported, or was left out, with the reason.
#
# Two lists beside the runner say what is known, and a run fails where the package does worse:
#
# - scripts/public-tests/known-failures/ has the records that fail, in a file for each package. A failure that is not
#   there fails the run, and so does an entry that no longer fails, so the list only shrinks. An entry whose record did
#   not run, since it stands behind another one, says nothing.
# - scripts/public-tests/passed.txt has how many records of each file pass, as the line of the file in the output says
#   it. What the package refuses as unsupported is no failure, and what stands behind it is left out, so a file that
#   passes fewer than its number fails the run. So does one without a number, but for a run with --long, and the run
#   prints the lines that the list needs. Where a file passes more, the run says so and passes.
#
#   scripts/run-public-tests.sh            the selection of each run, a few minutes
#   scripts/run-public-tests.sh --long     every file of sqllogictest, hours; the first time it fetches 1 GB
#   scripts/run-public-tests.sh --renew    writes both lists anew for the files of this run, with or without --long
#   scripts/run-public-tests.sh --sqlite3 <path>
#                                          runs them through that sqlite3 in the place of the package, which passes each
#                                          one where the readers of the files are right; neither list counts
#
# --only <text> takes the files whose name holds the text, and --programs <count> bounds the programs at once, which are
# otherwise one for each core, up to 4. It needs x86-64 Linux with curl, unzip, git, and a C compiler. A run of CI never
# writes the lists, and neither does one with --sqlite3.
set -eu

. "$(dirname "$0")/script-base.sh"
. "$root/scripts/sqlite-archive.sh"
. "$root/scripts/public-tests/sqllogictest-mirror.sh"

is_test_platform ||
  fail "the test program is built for x86-64 Linux; the run of CI on your pull request gives the verdict"

selection=short
for option in "$@"; do
  case "$option" in
    --long) selection=long ;;
    --renew) [ -z "${CI:-}" ] || fail "a run of CI does not write the lists of what fails and what passes" ;;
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
