#!/usr/bin/env bash
# Pack the package, install the tarball into a temporary project, and smoke test the installed CLI.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

(cd "$repo" && npm pack --pack-destination "$work" --silent >/dev/null)
tarball="$(ls "$work"/pakemin-*.tgz)"

mkdir "$work/install" && cd "$work/install"
npm init -y >/dev/null
npm install --no-audit --no-fund "$tarball" >/dev/null
pakemin="$PWD/node_modules/.bin/pakemin"

"$pakemin" --help >/dev/null
"$pakemin" --version

project="$work/project"
mkdir "$project"
"$pakemin" init "$project" >/dev/null
"$pakemin" adapters generate "$project" >/dev/null
"$pakemin" validate "$project" --adapters

# check: needs a Git repository and a governance manifest.
cd "$project"
git init -q
printf 'formatVersion: "0"\nscopes:\n  - id: repository\n    paths: ["**"]\n' > .ai/pakemin.yaml
git add -A
git -c user.name=smoke -c user.email=smoke@example.com commit -qm base
"$pakemin" check . --baseline=HEAD --working-tree >/dev/null

# Symlink containment: init must refuse to write through a symlink that leaves the target.
cd "$work"
mkdir sym outside
ln -s "$work/outside" sym/.ai
if "$pakemin" init sym 2>/dev/null; then
  echo "smoke: init followed an escaping symlink" >&2
  exit 1
fi
if [ -n "$(ls -A outside)" ]; then
  echo "smoke: files were written outside the target root" >&2
  exit 1
fi

echo "Tarball smoke test passed"
