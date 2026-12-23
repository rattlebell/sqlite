# What every script of this folder starts with, which sources this before anything else. It sets root, the folder of the
# checkout, and defines fail, which takes a message, prints it with the name of the script, and ends the script.

root=$(cd "$(dirname "$0")/.." && pwd)

fail() {
  echo "$(basename "$0"): $1" >&2
  exit 1
}
