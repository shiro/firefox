# Nix build

Run from anywhere in the checkout:

- `nix/develop.sh` opens a shell for `./mach` (`opt` or `default` for the others).
- `nix/build-release.sh` builds the release of `main`.
- `nix/upload-to-github.sh` publishes it, for the flake input `github:shiro/firefox/nix-release`.

`main` can be force-pushed at any time, also between building and publishing.
Never force-push or delete the `nix-release` branch, and keep the published
releases: machines have them locked.

The release and its caches go to `.nix-state/`, what `./mach` builds to `objdir-*`.
