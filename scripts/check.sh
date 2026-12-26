#!/usr/bin/env bash
# The check of the repository that builds and tests, the same on a machine and in CI, with no
# argument: the tests of the scripts, in every folder below scripts, pass; every package is wired into the
# test program, carries the root LICENSE, keeps what scripts/check-package-rules.mjs holds,
# which is rules 1 and 3 to 7 of CONTRIBUTING.md as far as a search of the code and the manifests can, the
# column "Builds on" of the README, and that the tests hold the examples in the README of sqlite, and passes
# the local rules of a publish; then the test program builds and runs. Exit 0 is a pass.
# scripts/check-against-sqlite.sh and scripts/check-verified-build.sh are the other checks.
set -eu

. "$(dirname "$0")/script-base.sh"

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

step="test the scripts"
# Quoted, so that node finds the files in every folder, however deep, which sh would not.
node --test "$root/scripts/**/*.test.mjs"

step="find bell"
. "$root/scripts/test-program.sh"

step="wire every package into the test program"
for dir in "$root"/packages/*/; do
  [ -d "$dir" ] || continue
  name=$(basename "$dir")
  [ -f "$root/tests/$name/rattlebell.json" ] ||
    fail "packages/$name: tests/$name/rattlebell.json, the manifest of its tests, is missing"
  node -e '
    const [manifest, name] = process.argv.slice(1);
    const dependency = (require(manifest).dependencies ?? {})["rattlebell__" + name];
    process.exit(dependency?.path === "../../packages/" + name ? 0 : 1);
  ' "$root/tests/$name/rattlebell.json" "$name" ||
    fail "packages/$name: tests/$name/rattlebell.json does not take rattlebell__$name by the path ../../packages/$name"
  # The whole line as main writes it, so a call in a comment or of a longer name does not count. The build
  # refuses the call without its dependency in tests/rattlebell.json.
  grep -Fqx "    ${name}_tests::run();" "$root/tests/src/main.rt" ||
    fail "packages/$name: tests/src/main.rt does not call ${name}_tests::run(); on a line of its own"
done

step="compare each package LICENSE with the root LICENSE"
for dir in "$root"/packages/*/; do
  [ -d "$dir" ] || continue
  cmp -s "$root/LICENSE" "$dir/LICENSE" ||
    fail "packages/$(basename "$dir")/LICENSE is missing or differs from the root LICENSE"
done

step="keep the packages to the rules of CONTRIBUTING.md and the table of the README"
node "$root/scripts/check-package-rules.mjs"

# Packs each package in memory and checks it by the rules of a publish, with no login, no request, and no file.
step="check each package as a publish would"
for dir in "$root"/packages/*/; do
  [ -d "$dir" ] || continue
  (cd "$dir" && "$bell" publish --dry-run)
done

step="build the test program"
build_test_program

step="run the test program"
if [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ]; then
  "$test_program"
else
  docker run --rm --platform linux/amd64 --network none \
    --volume "$(dirname "$test_program"):/build:ro" "$runner_image" "/build/$(basename "$test_program")"
fi
echo "check.sh: every package passed"
