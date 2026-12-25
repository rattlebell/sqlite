# The build of the test program, for the checks that run it. A script sources this behind script-base.sh. It sets bell
# and test_program and defines build_test_program.

bell="$root/node_modules/.bin/bell"
test_program="$root/tests/.rattlebell/build/test_program"

[ -x "$bell" ] || fail "no bell at node_modules/.bin/bell: run pnpm install --frozen-lockfile"

# A subshell, so the caller stays in its folder.
build_test_program() (
  cd "$root/tests"
  "$bell" toolchain install
  "$bell" install
  "$bell" build
)
