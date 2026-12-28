{
  description = "Firefox with built-in Surfingkeys, built from this repository";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    # The scripts here override this with a commit of the local checkout.
    src = {
      url = "git+https://github.com/shiro/firefox?ref=main&shallow=1";
      flake = false;
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      src,
    }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      inherit (pkgs) lib;

      # ---- Settings shared by every kind of build -------------------------

      base = pkgs.buildMozillaMach {
        pname = "firefox";
        version = lib.fileContents "${src}/browser/config/version.txt";
        inherit src;
        branding = "browser/branding/nightly";
        # Release tarballs ship this file, git checkouts don't.
        extraPostPatch = ''
          echo ${src.lastModifiedDate} > sourcestamp.txt
        '';
        meta = {
          description = "Firefox built from the main branch";
          license = lib.licenses.mpl20;
          mainProgram = "firefox";
          platforms = [ system ];
        };
      };

      mkUnwrapped =
        { optimised }:
        (base.override {
          # LTO and PGO make a faster browser but a far slower build.
          enableLTO = optimised;
          enablePGO = optimised;
          enableDebugSymbols = false;
          enableCrashReporter = false;
          enableOfficialBranding = false;
        }).overrideAttrs
          (old: {
            # Adjust for where the main branch has moved ahead of nixpkgs.
            configureFlags = lib.subtractLists [
              # Removed upstream.
              "--enable-system-pixman"
              # Needs a newer NSS than nixpkgs has, so build the in-tree copy.
              "--with-system-nss"
            ] old.configureFlags;
            buildInputs = lib.remove pkgs.nss_latest old.buildInputs;
          });

      # ---- Packaged builds (`nix build`) ----------------------------------

      quick = mkUnwrapped { optimised = false; };
      # Published on GitHub, so without Mozilla's Nightly name and logo.
      release = (mkUnwrapped { optimised = true; }).overrideAttrs (old: {
        configureFlags = map (
          lib.replaceStrings [ "browser/branding/nightly" ] [ "browser/branding/unofficial" ]
        ) old.configureFlags;
      });

      firefox = pkgs.wrapFirefox quick { };

      # ---- Incremental builds (`nix/develop.sh`, then ./mach) --------

      wasmCC = pkgs.pkgsCross.wasm32-wasip1.stdenv.cc;

      mkMachShell =
        profile: flags:
        pkgs.mkShell.override { inherit (quick) stdenv; } {
          inputsFrom = [ quick ];
          packages = [
            pkgs.clippy
            pkgs.rustfmt
            pkgs.sccache
          ];

          inherit (quick) hardeningDisable;
          inherit (quick.drvAttrs.env or quick) HOST_CC HOST_CXX;

          FIREFOX_PROFILE = profile;
          NIX_MOZCONFIG = pkgs.writeText "mozconfig-nix-${profile}" (
            lib.concatMapStrings (flag: "ac_add_options ${flag}\n") (
              flags
              ++ [
                "--enable-linker=lld"
                # Use the Nix toolchain; don't download Mozilla's.
                "--disable-bootstrap"
                # Caches C++ and Rust output across clobbers.
                "--with-ccache=sccache"
              ]
            )
          );
          WASM_CC = "${wasmCC}/bin/${wasmCC.targetPrefix}cc";
          WASM_CXX = "${wasmCC}/bin/${wasmCC.targetPrefix}c++";
          MACH_BUILD_PYTHON_NATIVE_PACKAGE_SOURCE = "system";
          # The window class, as in the packaged builds. Otherwise it's "firefox-default".
          MOZ_APP_REMOTINGNAME = "firefox";
          MOZ_NOSPAM = "1";

          shellHook = ''
            unset AS
            root="$(git rev-parse --show-toplevel)"
            export MOZCONFIG="$root/nix/mozconfig"
            export MOZBUILD_STATE_PATH="$root/.nix-state/mozbuild"
            export SCCACHE_DIR="$root/.nix-state/sccache"
            export SCCACHE_CACHE_SIZE=30G
            export LD_LIBRARY_PATH="${firefox.libs}''${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
            export XDG_DATA_DIRS="$GSETTINGS_SCHEMAS_PATH''${XDG_DATA_DIRS:+:$XDG_DATA_DIRS}"
          '';
        };
    in
    {
      packages.${system} = {
        default = firefox;
        release = pkgs.wrapFirefox release { };
        # What upload-to-github.sh packs up.
        release-unwrapped = release;
      };

      devShells.${system} = {
        # Run the quick packaged build.
        default = pkgs.mkShellNoCC {
          packages = [ firefox ];
          # Keep this build away from the profile of your everyday Firefox.
          shellHook = ''
            export XRE_PROFILE_PATH="$(git rev-parse --show-toplevel)/.nix-state/profile"
            mkdir -p "$XRE_PROFILE_PATH"
          '';
        };

        # For iterating on changes: tests enabled, fast to link.
        dev = mkMachShell "dev" (
          lib.subtractLists [
            "--disable-tests"
            "--enable-release"
            "--enable-elf-hack"
          ] quick.configureFlags
          ++ [ "--disable-elf-hack" ]
        );

        # Same flags as the quick packaged build, but incremental.
        opt = mkMachShell "opt" quick.configureFlags;
      };
    };
}
