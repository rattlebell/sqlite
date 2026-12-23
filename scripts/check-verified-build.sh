#!/usr/bin/env bash
# The verified build of every package and of the test program: bell check in the image rattlebell.com checks a published
# version in, with the bell and the Bazel of that image and the toolchain tests/rattlebell.json pins. The checkout is
# mounted read-only: the build runs on a copy inside the container, with tests/rattlebell.lock as it stands. The
# arguments go to bell check, and once the installs are through, the exit status is the one of bell check, which
# https://rattlebell.com/docs/checking explains under "Exit status".
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)

# The digest the tag 0.1.2 of ghcr.io/rattlebell/checker names, as docker pull ghcr.io/rattlebell/checker:0.1.2 prints
# it. No page names the digest the registry pins, so this copy can lag the image of the platform: renew it with each
# newer tag of the image, and read "The verified build" in CONTRIBUTING.md again with the bell that tag brings.
checker_image="ghcr.io/rattlebell/checker@sha256:9f3c6e2e066d06b8dfd6108c7b5e5af178d397ad81385ded93b2f3f54484b47c"

# exec makes bell the process that Ctrl-C reaches, so it still reports what it decided.
docker run --rm --init --platform linux/amd64 --user checker --env HOME=/home/checker \
  --volume "$root:/sqlite:ro" --workdir /home/checker --entrypoint sh "$checker_image" -euc '
    mkdir project
    cp -R /sqlite/packages /sqlite/tests project/
    # Without what an earlier build on the machine left behind, the copy starts as a fresh checkout does.
    find project -name .rattlebell -prune -exec rm -rf {} +
    cd project/tests
    bell toolchain install --proof-kit --frozen-lockfile
    bell install --frozen-lockfile
    exec bell check "$@"
  ' sh "$@"
