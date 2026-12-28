#!/usr/bin/env bash
# Publishes the last ./build-release.sh result as a GitHub release, together with
# a small flake (from ./dist) that downloads it instead of compiling.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
state=$(dirname "$PWD")/.nix-state

repo=shiro/firefox

[ -e "$state/result-release/lib/firefox" ] && [ -f "$state/release.rev" ] || {
  echo "Run ./build-release.sh first." >&2
  exit 1
}
rev=$(cat "$state/release.rev")
gh api "repos/$repo/commits/$rev" --silent || {
  echo "Commit $rev is not on GitHub yet. Push it first." >&2
  exit 1
}

version=$(sed -n 's/^Version=//p' "$state/result-release/lib/firefox/application.ini")
tag="v$version-${rev:0:10}"
asset="firefox-$version-x86_64-linux.tar.zst"
url="https://github.com/$repo/releases/download/$tag"
nixpkgs=$(nix eval --raw --impure --expr \
  '(builtins.fromJSON (builtins.readFile ./flake.lock)).nodes.nixpkgs.locked.rev')

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/flake"

echo "Packing $asset"
# -h: the build output has symlinks into its own store path.
tar -C "$state/result-release/lib" -h --sort=name --owner=0 --group=0 --mtime=@1 -cf - firefox |
  zstd -q -T0 -19 -o "$work/$asset"
hash=$(nix hash file "$work/$asset")
# The build sandbox can't read $work, so the test takes the tarball from the store.
nix-store --add-fixed sha256 "$work/$asset" >/dev/null

cp dist/flake.nix "$work/flake/"
write_release_json() {
  printf '{\n  "version": "%s",\n  "url": "%s",\n  "hash": "%s"\n}\n' \
    "$version" "$1" "$hash" >"$work/flake/release.json"
}
write_release_json "file://$work/$asset"
nix flake lock "path:$work/flake" \
  --override-input nixpkgs "github:NixOS/nixpkgs/$nixpkgs"

echo "Testing the package before uploading it"
nix build "path:$work/flake" --no-write-lock-file -o "$work/result"
profile=$(mktemp -d -p "$work")
timeout 120 "$work/result/bin/firefox" --headless --no-remote --profile "$profile" \
  --screenshot "$work/smoke.png" 'data:text/html,<h1>ok</h1>' >"$work/smoke.log" 2>&1 &&
  [ -s "$work/smoke.png" ] || {
  cat "$work/smoke.log" >&2
  exit 1
}

write_release_json "$url/$asset"
tar -C "$work" -czf "$work/flake.tar.gz" flake

gh release create "$tag" "$work/$asset" "$work/flake.tar.gz" \
  --repo "$repo" --target "$rev" --title "Firefox $version with Surfingkeys" \
  --notes "Prebuilt for x86_64 NixOS, built from $rev.

\`\`\`nix
inputs.firefox-sk.url = \"$url/flake.tar.gz\";
\`\`\`"

echo "Flake input: $url/flake.tar.gz"
