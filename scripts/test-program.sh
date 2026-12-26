# The test program, for the scripts that run or prove it. A script sources this behind script-base.sh. It sets bell,
# test_program, and optimized_test_program and defines build_test_program, build_optimized_test_program, and
# print_compiler_folder.

bell="$root/node_modules/.bin/bell"
test_program="$root/tests/.rattlebell/build/test_program"
optimized_test_program="$root/tests/.rattlebell/optimized/release/test_program"

[ -x "$bell" ] || fail "no bell at node_modules/.bin/bell: run pnpm install --frozen-lockfile"

# A subshell, so the caller stays in its folder.
build_test_program() (
  cd "$root/tests"
  "$bell" install
  "$bell" build
)

# bell has no option for it, so this hands the tests/Rattle.json that bell install writes to cargo-rattle, the tool of
# the compiler itself, whose --release is -O3. That takes less than a minute. What the compiler notes is shown where it
# fails. The old file goes first: bell keeps one that an editor changed, and then the old copies of the sources too.
build_optimized_test_program() (
  cd "$root/tests"
  rm -f Rattle.json
  "$bell" install
  "$bell" toolchain install
  compiler_folder=$(print_compiler_folder)
  notes=$("$compiler_folder/cargo-rattle" build --release --offline --bin test_program \
    --compiler "$compiler_folder" --target-dir .rattlebell/optimized 2>&1) || fail "$notes"
)

# Prints the folder in which bell keeps the compiler that tests/rattlebell.lock names. No command of bell tells it:
# docs/toolchains.md of rattlebell/rattlebell says how the store is laid out.
print_compiler_folder() {
  node -e '
    const { readFileSync } = require("node:fs");
    const [store, lock] = process.argv.slice(1);
    const { compiler, buildIntegrity } = JSON.parse(readFileSync(lock, "utf8")).toolchain;
    const release = `${compiler.distribution}@${compiler.version}@${compiler.commit}@${compiler.target}`;
    const archive = Buffer.from(buildIntegrity.replace("sha256-", ""), "base64").toString("hex");
    console.log(`${store}/compilers/${release}/${archive}`);
  ' "${RATTLEBELL_HOME:-$HOME/.rattlebell}" "$root/tests/rattlebell.lock"
}
