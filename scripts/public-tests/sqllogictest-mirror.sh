# The mirror of sqllogictest, whose test files scripts/run-public-tests.sh runs. A script sources this behind
# script-base.sh and sqlite-archive.sh. It sets sqllogictest_folder, the folder of the mirror, and defines
# fetch_sqllogictest_mirror.
#
# Its folder stands beside the archives of SQLite in the cache of the user. Nothing of it is copied into this
# repository. git holds each file to the hash of the commit: it takes the commit by its hash, and a file that changed
# since shows as a difference.
#
# The whole mirror is 1.1 GB. A run takes the names of all files and the content of those it reads alone, which comes in
# about 2 seconds, as 6 MB, and takes 71 MB on the disk. Only the long selection fetches the rest.

sqllogictest_address=https://github.com/gregrahn/sqllogictest
sqllogictest_commit=c93ac416f05635ff5cc490009add936d9753d01d
sqllogictest_folder="$sqlite_cache/sqllogictest"

# fetch_sqllogictest_mirror short|long: puts the files of the selection below $sqllogictest_folder/test.
fetch_sqllogictest_mirror() {
  if [ ! -d "$sqllogictest_folder/.git" ]; then
    git init --quiet "$sqllogictest_folder"
    git -C "$sqllogictest_folder" remote add origin "$sqllogictest_address"
  fi
  if ! git -C "$sqllogictest_folder" cat-file -e "$sqllogictest_commit^{commit}" 2>/dev/null; then
    git -C "$sqllogictest_folder" fetch --quiet --depth 1 --filter=blob:none origin "$sqllogictest_commit" ||
      fail "github.com gave no commit $sqllogictest_commit of $sqllogictest_address: try again later"
  fi
  if [ "$1" = long ]; then
    echo /test/
  else
    node "$root/scripts/public-tests/print-mirror-paths.mjs"
  fi | git -C "$sqllogictest_folder" sparse-checkout set --no-cone --stdin
  git -C "$sqllogictest_folder" -c advice.detachedHead=false checkout --quiet "$sqllogictest_commit" ||
    fail "the files of $sqllogictest_address did not come: try again later"
  git -C "$sqllogictest_folder" diff --quiet HEAD ||
    fail "$sqllogictest_folder is not what its commit holds: delete the folder and try again"
}
