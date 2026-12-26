# The sqlite3 that keeps samples of each index in sqlite_stat4 and plans by them, which sqlite.org does not publish: the
# shell of the source archive, compiled with SQLITE_ENABLE_STAT4. A script sources this behind script-base.sh and
# sqlite-archive.sh. It defines build_sampling_sqlite.
#
# It needs a C compiler and GNU make, and no Tcl: the makefile of SQLite compiles the interpreter it brings along. The
# build takes about 20 seconds and its result stays in the cache of the user, under a name that changes with this file
# and with the version.

# What the shell of sqlite.org is compiled with too, as far as a statement or a plan of the comparison shows it.
sampling_options="-DSQLITE_ENABLE_STAT4 -DSQLITE_DQS=0 -DSQLITE_STRICT_SUBTYPE=1 -DSQLITE_ENABLE_MATH_FUNCTIONS
  -DSQLITE_ENABLE_PERCENTILE -DSQLITE_ENABLE_UNKNOWN_SQL_FUNCTION"

# What it does without: threads and extensions from a file, each of which asks for a library.
sampling_omissions="-DSQLITE_THREADSAFE=0 -DSQLITE_OMIT_LOAD_EXTENSION"

does_sampling_sqlite_run() {
  [ -x "$1" ] && [ "$("$1" -batch -init /dev/null :memory: "SELECT sqlite_compileoption_used('ENABLE_STAT4')")" = 1 ]
}

# build_sampling_sqlite <folder>: sets sampling_sqlite3 to the path of the program. The folder exists, and takes what the
# build needs.
build_sampling_sqlite() {
  sampling_hash=$(sha256sum "$root/scripts/sampling-sqlite.sh" | cut -c 1-16)
  sampling_sqlite3="$sqlite_cache/sqlite3-stat4-$sqlite_archive_number-$sampling_hash"
  if does_sampling_sqlite_run "$sampling_sqlite3" 2>&-; then
    return
  fi
  sampling_log="$1/sampling-sqlite.log"
  sampling_build="$1/sampling-sqlite"
  sampling_source="$1/$sqlite_source_folder"
  unpack_sqlite_archive "$sqlite_source_archive" "$sqlite_source_hash" "$1" "$sqlite_source_folder/*"
  mkdir "$sampling_build"
  {
    make -C "$sampling_build" -f "$sampling_source/Makefile.linux-generic" TOP="$sampling_source" sqlite3.c shell.c &&
      cc -O1 $sampling_options $sampling_omissions -o "$sampling_build/sqlite3" "$sampling_build/shell.c" \
        "$sampling_build/sqlite3.c" -lm
  } >> "$sampling_log" 2>&1 || {
    tail -n 20 "$sampling_log" >&2
    fail "the sqlite3 with SQLITE_ENABLE_STAT4 does not build"
  }
  does_sampling_sqlite_run "$sampling_build/sqlite3" || fail "the sqlite3 with SQLITE_ENABLE_STAT4 does not run"
  mv "$sampling_build/sqlite3" "$sampling_sqlite3"
}
