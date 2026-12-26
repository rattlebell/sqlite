# The build of the test program, for the scripts that run it. A script sources this behind script-base.sh. It sets bell,
# test_program, and optimized_test_program and defines build_test_program and build_optimized_test_program.

bell="$root/node_modules/.bin/bell"
test_program="$root/tests/.rattlebell/build/test_program"
optimized_test_program="$root/tests/.rattlebell/build/optimized_test_program"

[ -x "$bell" ] || fail "no bell at node_modules/.bin/bell: run pnpm install --frozen-lockfile"

# A subshell, so the caller stays in its folder.
build_test_program() (
  cd "$root/tests"
  "$bell" toolchain install
  "$bell" install
  "$bell" build
)

# bell has no option for it, so this runs the command that bell prints with -O3 of rattle, which takes about a minute.
# Of two --output rattle takes the last. What the compiler notes is shown where it fails.
build_optimized_test_program() (
  cd "$root/tests"
  "$bell" toolchain install
  "$bell" install
  "$bell" build --print --json | node -e '
    const { spawnSync } = require("node:child_process");
    const [output] = process.argv.slice(1);
    const [[file, ...options]] = JSON.parse(require("node:fs").readFileSync(0, "utf8")).result.commands;
    const build = spawnSync(file, [...options, "-O3", "--output", output], { encoding: "utf8" });
    if (build.status !== 0) {
      console.error(build.stderr || String(build.error));
      process.exit(1);
    }
  ' "$optimized_test_program"
)
