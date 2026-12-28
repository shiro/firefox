# Nix build

Run from anywhere in the checkout:

- `nix/develop.sh` opens a shell for `./mach` (`opt` or `default` for the others).
- `nix/build-release.sh` builds the release of `main`.
- `nix/upload-to-github.sh` publishes it.

The release and its caches go to `.nix-state/`, what `./mach` builds to `objdir-*`.
