#!/usr/bin/env bash
# Measures the package sqlite against the C library of SQLite and prints the table that stands in packages/sqlite/README.md
# under "How fast it is". No workflow runs it. All cases take about two minutes behind a build of about one:
#
#   scripts/benchmark.sh              every case of scripts/benchmark/cases.mjs
#   scripts/benchmark.sh join         the case of this name alone
#
# The C library is the one within Node, by node:sqlite, so nothing is fetched and the version is that of the Node that
# runs this, which the output names. Leave the machine alone meanwhile. It needs x86-64 Linux, since the test program is
# built for it.
set -eu

. "$(dirname "$0")/script-base.sh"

[ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ] || fail "the benchmark needs x86-64 Linux"
[ "$#" -le 1 ] || fail "at most one argument, the name of a case"

. "$root/scripts/test-program.sh"
# Standard output is the table alone.
build_optimized_test_program >&2
node --disable-warning=ExperimentalWarning "$root/scripts/benchmark/main.mjs" "$optimized_test_program" "$@"
