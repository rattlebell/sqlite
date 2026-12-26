# The archives of the SQLite the port follows, which the scripts take from sqlite.org. A script sources this behind
# script-base.sh. It sets sqlite_version, the name and the hash of each archive, and sqlite_source_folder, the folder
# all members of the source archive stand in, and sqlite_cache, the folder of the cache of the user that keeps what the
# scripts take or build of SQLite, and defines unpack_sqlite_archive.
#
# An archive comes from the site once and stays in that cache.

sqlite_version=3.55.0
sqlite_archive_number=3550000
sqlite_archive_address=https://sqlite.org/2026
sqlite_source_folder="sqlite-src-$sqlite_archive_number"
sqlite_cache="${XDG_CACHE_HOME:-$HOME/.cache}/rattlebell-sqlite"

# Each archive with the SHA3-256 https://sqlite.org/download.html prints for it.
sqlite_tools_archive="sqlite-tools-linux-x64-$sqlite_archive_number.zip"
sqlite_tools_hash=e719dd809f30c717a08802d24005ad1d37db02815622c0500ec175342c1b52f8
sqlite_source_archive="$sqlite_source_folder.zip"
sqlite_source_hash=1f452f4ec87773effe57e6cb21a437383b90837d4ad68873de3cecca3c193f0f

has_sqlite_archive_hash() {
  node -e '
    const [path, expected] = process.argv.slice(1);
    const archive = require("node:fs").readFileSync(path);
    const actual = require("node:crypto").createHash("sha3-256").update(archive).digest("hex");
    process.exit(actual === expected ? 0 : 1);
  ' "$1" "$2"
}

# unpack_sqlite_archive <archive> <hash> <folder> <member>...: puts the members of the archive into the folder, which
# exists.
unpack_sqlite_archive() {
  archive_name=$1
  archive_hash=$2
  archive_folder=$3
  shift 3
  archive_url="$sqlite_archive_address/$archive_name"
  archive="$sqlite_cache/$archive_name"
  if [ ! -f "$archive" ]; then
    curl --fail --silent --show-error --location --retry 3 --max-time 120 --output "$archive_folder/$archive_name" \
      "$archive_url" || fail "sqlite.org gave no $archive_url: try again later"
    has_sqlite_archive_hash "$archive_folder/$archive_name" "$archive_hash" ||
      fail "the SHA3-256 of $archive_url is not $archive_hash"
    mkdir -p "$sqlite_cache"
    mv "$archive_folder/$archive_name" "$archive"
  fi
  # A copy that is damaged or was changed since fails too.
  has_sqlite_archive_hash "$archive" "$archive_hash" ||
    fail "the SHA3-256 of $archive is not $archive_hash: delete the file and try again"
  unzip -q "$archive" "$@" -d "$archive_folder"
}
