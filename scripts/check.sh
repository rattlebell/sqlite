#!/usr/bin/env bash
# The check of the repository that builds and tests, the same on a machine and in CI, with no
# argument: the tests of the release scripts in scripts/release pass; every package is wired into the
# test program, carries the root LICENSE, keeps the rules of CONTRIBUTING.md that no compiler holds, and
# passes the local rules of a publish; then the test program builds and runs. Exit 0 is a pass.
# scripts/check-verified-build.sh is the other check.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
bell="$root/node_modules/.bin/bell"

# The distroless image bell builds in. A copy of COMPILER_CONTAINER_IMAGE in
# apps/cli/src/toolchain/container.ts of rattlebell/rattlebell at the bell version package.json pins;
# no command of bell prints it, so renew it with that version.
runner_image="gcr.io/distroless/static-debian13@sha256:7f8dc7b7524fd10b4b855490a1837aacb4fb0be153f80e181c56902210f6a94f"

finish() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "check.sh: step \"$step\" failed" >&2
  fi
  exit "$status"
}
trap finish EXIT

fail() {
  echo "check.sh: $1" >&2
  exit 1
}

step="test the release scripts"
node --test "$root"/scripts/release/*.test.mjs

step="find bell"
[ -x "$bell" ] || fail "no bell at node_modules/.bin/bell: run pnpm install --frozen-lockfile"

step="wire every package into the test program"
for dir in "$root"/packages/*/; do
  [ -d "$dir" ] || continue
  name=$(basename "$dir")
  node -e '
    const [manifest, name] = process.argv.slice(1);
    const dependency = (require(manifest).dependencies ?? {})["rattlebell__" + name];
    process.exit(dependency?.path === "../packages/" + name ? 0 : 1);
  ' "$root/tests/rattlebell.json" "$name" ||
    fail "packages/$name: tests/rattlebell.json has no dependency rattlebell__$name with the path ../packages/$name"
  # The whole line as main writes it, so a call in a comment or of a longer name does not count. The build
  # refuses the call without its mod line.
  grep -Fqx "    $name::run();" "$root/tests/src/main.rt" ||
    fail "packages/$name: tests/src/main.rt does not call $name::run(); on a line of its own"
done

step="compare each package LICENSE with the root LICENSE"
for dir in "$root"/packages/*/; do
  [ -d "$dir" ] || continue
  cmp -s "$root/LICENSE" "$dir/LICENSE" ||
    fail "packages/$(basename "$dir")/LICENSE is missing or differs from the root LICENSE"
done

step="keep the code of the packages to the rules of CONTRIBUTING.md"
cd "$root"
# Rule 1: the one file that reaches Linux. The pattern takes the name anywhere in an attribute.
unconfined=$(grep -rnE --include='*.rt' '#!?\[[^]]*unconfined' packages | grep -v '^packages/sqlite_vfs/src/linux\.rt:' || true)
[ -z "$unconfined" ] || fail "code outside packages/sqlite_vfs/src/linux.rt is marked unconfined:
$unconfined"
# Rule 5: the one package whose calls into std have a requires.
proofs=$(find packages -name '*.antt' ! -path packages/sqlite_vfs/proofs/Lib.antt)
[ -z "$proofs" ] || fail "a proof file beside packages/sqlite_vfs/proofs/Lib.antt:
$proofs"
# Rule 7: each path of a core file by its first two segments, so a list in braces after crate:: fails too.
core_edges=$(grep -rnoE --include='*.rt' 'rattlebell__[a-z0-9_]+|crate::[a-z0-9_{*]+|super::super' packages/*/src/core/ 2>/dev/null |
  grep -vE ':(rattlebell__sqlite_format|crate::core)$' || true)
[ -z "$core_edges" ] || fail "a core file reaches past sqlite_format and crate::core:
$core_edges"

# Packs each package in memory and checks it by the rules of a publish, with no login, no request, and no file.
step="check each package as a publish would"
for dir in "$root"/packages/*/; do
  [ -d "$dir" ] || continue
  (cd "$dir" && "$bell" publish --dry-run)
done

cd "$root/tests"
step="bell toolchain install"
"$bell" toolchain install
step="bell install"
"$bell" install
step="bell build"
"$bell" build

step="run the test program"
build="$root/tests/.rattlebell/build"
if [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ]; then
  "$build/sqlite_tests"
else
  docker run --rm --platform linux/amd64 --network none \
    --volume "$build:/build:ro" "$runner_image" /build/sqlite_tests
fi
echo "check.sh: every package passed"
