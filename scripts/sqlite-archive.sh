# The archives of the SQLite the port follows, which the scripts take from sqlite.org. A script sources this once it has
# defined fail, which takes a message and ends the script. It sets sqlite_version and sqlite_source_folder, the folder all
# members of the source archive stand in, and defines unpack_sqlite_archive.
#
# An archive comes from the site once and stays in the cache of the user.

sqlite_version=3.55.0
sqlite_archive_number=3550000
sqlite_archive_address=https://sqlite.org/2026
sqlite_source_folder="sqlite-src-$sqlite_archive_number"

# The SHA3-256 https://sqlite.org/download.html prints for each archive.
sqlite_tools_hash=e719dd809f30c717a08802d24005ad1d37db02815622c0500ec175342c1b52f8
sqlite_source_hash=1f452f4ec87773effe57e6cb21a437383b90837d4ad68873de3cecca3c193f0f

has_sqlite_archive_hash() {
  node -e '
    const [path, expected] = process.argv.slice(1);
    const archive = require("node:fs").readFileSync(path);
    const actual = require("node:crypto").createHash("sha3-256").update(archive).digest("hex");
    process.exit(actual === expected ? 0 : 1);
  ' "$1" "$2"
}

# unpack_sqlite_archive <tools | source> <folder> <member>...: puts the members of the archive into the folder, which
# exists.
unpack_sqlite_archive() {
  case "$1" in
    tools)
      archive_name="sqlite-tools-linux-x64-$sqlite_archive_number.zip"
      archive_hash=$sqlite_tools_hash
      ;;
    source)
      archive_name="$sqlite_source_folder.zip"
      archive_hash=$sqlite_source_hash
      ;;
    *) fail "sqlite.org is asked for no archive \"$1\"" ;;
  esac
  archive_folder=$2
  shift 2
  archive_url="$sqlite_archive_address/$archive_name"
  archive_cache="${XDG_CACHE_HOME:-$HOME/.cache}/rattlebell-sqlite"
  archive="$archive_cache/$archive_name"
  if [ ! -f "$archive" ]; then
    curl --fail --silent --show-error --location --retry 3 --max-time 120 --output "$archive_folder/$archive_name" \
      "$archive_url" || fail "sqlite.org gave no $archive_url: try again later"
    has_sqlite_archive_hash "$archive_folder/$archive_name" "$archive_hash" ||
      fail "the SHA3-256 of $archive_url is not $archive_hash"
    mkdir -p "$archive_cache"
    mv "$archive_folder/$archive_name" "$archive"
  fi
  # A copy that is damaged or was changed since fails too.
  has_sqlite_archive_hash "$archive" "$archive_hash" ||
    fail "the SHA3-256 of $archive is not $archive_hash: delete the file and try again"
  unzip -q "$archive" "$@" -d "$archive_folder"
}
