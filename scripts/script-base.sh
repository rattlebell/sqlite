# What every script of this folder starts with, which sources this before anything else. It sets root, the folder of the
# checkout, and defines fail, which takes a message, prints it with the name of the script, and ends the script, and
# is_test_platform, which says whether the test program runs on this machine, since it is built for x86-64 Linux.

root=$(cd "$(dirname "$0")/.." && pwd)

fail() {
  echo "$(basename "$0"): $1" >&2
  exit 1
}

is_test_platform() {
  [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ]
}
