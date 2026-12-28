# Nix build

Run from anywhere in the checkout:

- `nix/develop.sh` opens a shell for `./mach` (`opt` or `default` for the others).
- `nix/build-release.sh` builds the release of `main`.
- `nix/upload-to-github.sh` publishes it.

Build output and caches go to `.nix-state/`.
