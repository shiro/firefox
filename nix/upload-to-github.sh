#!/usr/bin/env bash
# Publishes the last ./build-release.sh result as a GitHub release, and a small
# flake (from ./dist) that downloads it instead of compiling as a new commit on
# the `nix-release` branch. Safe to run again if it fails halfway.
#
# Machines lock commits of `nix-release`, so it must never be force-pushed, and
# published releases must stay. `main` can be force-pushed at any time.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
state=$(dirname "$PWD")/.nix-state

repo=shiro/firefox
branch=nix-release

[ -e "$state/result-release/lib/firefox" ] && [ -f "$state/release.rev" ] || {
  echo "Run ./build-release.sh first." >&2
  exit 1
}
rev=$(cat "$state/release.rev")
remote=$(git remote get-url --push origin)

version=$(sed -n 's/^Version=//p' "$state/result-release/lib/firefox/application.ini")
asset="firefox-$version-x86_64-linux.tar.zst"
if [ -f "$state/release.nixpkgs" ]; then
  nixpkgs=$(cat "$state/release.nixpkgs")
else
  nixpkgs=$(nix eval --raw --impure --expr \
    '(builtins.fromJSON (builtins.readFile ./flake.lock)).nodes.nixpkgs.locked.rev')
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/flake"

echo "Packing $asset"
# -h: the build output has symlinks into its own store path.
tar -C "$state/result-release/lib" -h --sort=name --owner=0 --group=0 --mtime=@1 -cf - firefox |
  zstd -q -T0 -19 -o "$work/$asset"
hash=$(nix hash file "$work/$asset")
# Named after the contents too, so another build of the same commit never
# replaces a file that some machine has locked.
sha=$(sha256sum "$work/$asset")
tag="v$version-${rev:0:10}-${sha:0:8}"
url="https://github.com/$repo/releases/download/$tag"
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

is_published() {
  curl -fsSL --retry 3 -o "$work/downloaded" "$url/$asset" &&
    [ "$(nix hash file "$work/downloaded")" = "$hash" ]
}

if is_published 2>/dev/null; then
  echo "Release $tag is already on GitHub"
else
  # The tag keeps the commit on GitHub, also when `main` has moved on without it.
  git push "$remote" "$rev:refs/tags/$tag"
  if gh release view "$tag" --repo "$repo" >/dev/null 2>&1; then
    # Left behind by an upload that failed.
    gh release upload "$tag" "$work/$asset" --repo "$repo" --clobber
    gh release edit "$tag" --repo "$repo" --draft=false
  else
    gh release create "$tag" "$work/$asset" \
      --repo "$repo" --verify-tag --title "Firefox $version with Surfingkeys" \
      --notes "Prebuilt for x86_64 NixOS, built from $rev.

\`\`\`nix
inputs.firefox-sk.url = \"github:$repo/$branch\";
\`\`\`"
  fi
  is_published || {
    echo "The uploaded $url/$asset can't be downloaded or is different. Run this again." >&2
    exit 1
  }
fi

# Last, so that the branch never points to a release that isn't there.
status=0
git ls-remote --exit-code --heads "$remote" "refs/heads/$branch" >/dev/null || status=$?
case $status in
0) git clone -q --single-branch --branch "$branch" "$remote" "$work/branch" ;;
2) # doesn't exist yet
  git init -q -b "$branch" "$work/branch"
  git -C "$work/branch" remote add origin "$remote"
  ;;
*) exit "$status" ;;
esac
cp "$work"/flake/{flake.nix,flake.lock,release.json} "$work/branch/"
git -C "$work/branch" add -f flake.nix flake.lock release.json
if git -C "$work/branch" diff --cached --quiet; then
  echo "$branch already has this release"
else
  git -C "$work/branch" commit -q -m "Release $tag" \
    -m "Point the flake to the prebuilt Firefox $version, built from $rev."
  git -C "$work/branch" push origin "HEAD:refs/heads/$branch"
fi

echo "Published $tag. Flake input: github:$repo/$branch"
