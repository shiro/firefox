#!/usr/bin/env bash
# Builds the LTO + PGO release of the main branch, on all cores.
set -euo pipefail
nix_dir=$(dirname "$(readlink -f "$0")")
root=$(dirname "$nix_dir")
state=$root/.nix-state
mkdir -p "$state"

# Built from the commit, so whatever is checked out or edited doesn't matter.
rev=$(git -C "$root" rev-parse "${REV:-main}")
nix build "path:$nix_dir#release-unwrapped" \
  --override-input src "git+file://$root?rev=$rev&shallow=1" --no-write-lock-file \
  --cores 0 --max-jobs auto -L -o "$state/result-release" "$@" 2>&1 | tee "$state/release.log"
echo "$rev" >"$state/release.rev"
echo "Built $(readlink -f "$state/result-release")"
