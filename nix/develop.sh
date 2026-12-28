#!/usr/bin/env bash
# Opens a build shell: `nix/develop.sh` (dev), `nix/develop.sh opt` or `default`.
set -euo pipefail
nix_dir=$(dirname "$(readlink -f "$0")")
root=$(dirname "$nix_dir")

# The commit that added this flake: it only changes when rebasing on upstream,
# so the source isn't copied again after every commit.
rev=$(git -C "$root" log --diff-filter=A -1 --format=%H -- nix/flake.nix)
shell=${1:-dev}
[ $# -eq 0 ] || shift
exec nix develop "path:$nix_dir#$shell" \
  --override-input src "git+file://$root?rev=$rev&shallow=1" --no-write-lock-file "$@"
