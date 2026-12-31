{
  description = "Firefox with built-in Surfingkeys, prebuilt for x86_64 NixOS";

  # Must stay the revision the release was built with. Don't make it follow
  # another nixpkgs: the binaries expect exactly these libraries.
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      inherit (pkgs) lib;
      release = lib.importJSON ./release.json;

      unwrapped = pkgs.stdenv.mkDerivation {
        pname = "firefox-unwrapped";
        inherit (release) version;
        src = pkgs.fetchurl { inherit (release) url hash; };

        nativeBuildInputs = [
          pkgs.autoPatchelfHook
          pkgs.patchelfUnstable
          pkgs.wrapGAppsHook3
          pkgs.zstd
        ];
        # What the source package links against, minus NSS: ours is bundled.
        buildInputs = lib.remove pkgs.nss_latest pkgs.firefox-unwrapped.buildInputs ++ [
          pkgs.stdenv.cc.cc.lib
          pkgs.adwaita-icon-theme
          # For libonnxruntime.so, which needs the protobuf it was built with.
          (lib.getLib (lib.findFirst (p: lib.getName p == "protobuf") pkgs.protobuf pkgs.onnxruntime.buildInputs))
        ];
        runtimeDependencies = [
          pkgs.curl
          pkgs.pciutils
          pkgs.libva.out
        ];
        appendRunpaths = [ "${pkgs.pipewire}/lib" ];
        # Firefox processes some relocations itself, from fixed offsets.
        patchelfFlags = [ "--no-clobber-old-sections" ];
        dontStrip = true;

        sourceRoot = "firefox";
        installPhase = ''
          runHook preInstall
          mkdir -p $out/lib/firefox $out/bin
          cp -a . $out/lib/firefox
          ln -s $out/lib/firefox/firefox $out/bin/firefox
          runHook postInstall
        '';

        doInstallCheck = true;
        installCheckPhase = ''
          $out/bin/firefox --version
        '';

        passthru = pkgs.firefox-unwrapped.passthru // {
          inherit (release) version;
        };
        meta = {
          description = "Firefox with built-in Surfingkeys";
          homepage = "https://github.com/shiro/firefox";
          license = lib.licenses.mpl20;
          mainProgram = "firefox";
          platforms = [ system ];
        };
      };
    in
    {
      packages.${system} = {
        default = pkgs.wrapFirefox unwrapped { };
        inherit unwrapped;
      };
    };
}
