#!/usr/bin/env bash
# Writes the two generated files of packages/sqlite_syntax: src/grammar.rt, the tokens, the keywords, and the tables of
# the parser, and src/parser/rules.rt, the rules of the grammar with the values of their symbols. It compiles Lemon, the
# parser generator of SQLite, and mkkeywordhash, its generator of keywords, out of the source of SQLite, runs them on
# parse.y, and scripts/grammar turns what they write into Rattle. With --check it writes nothing and fails where a file is
# not what it would write. It needs curl, unzip, and a C compiler.
#
# The dialect is that of the sqlite3 sqlite.org publishes, whose parse.y is built without a macro: no ORDER BY or LIMIT on
# UPDATE and DELETE, and no WITHIN GROUP.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
sources="$root/packages/sqlite_syntax/src"

fail() {
  echo "write-grammar.sh: $1" >&2
  exit 1
}

[ $# -eq 0 ] || [ "$*" = --check ] || fail "usage: scripts/write-grammar.sh [--check]"

. "$root/scripts/sqlite-archive.sh"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

unpack_sqlite_archive source "$work" "$sqlite_source_folder/src/parse.y" "$sqlite_source_folder/tool/lemon.c" \
  "$sqlite_source_folder/tool/lempar.c" "$sqlite_source_folder/tool/mkkeywordhash.c"
tools="$work/$sqlite_source_folder/tool"
grammar="$work/$sqlite_source_folder/src/parse.y"

cc -o "$work/lemon" "$tools/lemon.c"
cc -o "$work/mkkeywordhash" "$tools/mkkeywordhash.c"
"$work/lemon" -T"$tools/lempar.c" -d"$work" "$grammar"
"$work/lemon" -E "$grammar" > "$work/grammar.y"
"$work/mkkeywordhash" > "$work/keywordhash.h"
node "$root/scripts/grammar/write-grammar.mjs" "$sqlite_version" "$work" "$work"

if [ $# -eq 0 ]; then
  cp "$work/grammar.rt" "$sources/grammar.rt"
  cp "$work/rules.rt" "$sources/parser/rules.rt"
else
  cmp -s "$work/grammar.rt" "$sources/grammar.rt" && cmp -s "$work/rules.rt" "$sources/parser/rules.rt" ||
    fail "src/grammar.rt or src/parser/rules.rt of sqlite_syntax is not what this script writes: run scripts/write-grammar.sh"
fi
