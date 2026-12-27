{
  description = "Compile usercss styles into a Firefox storage.js for Stylus";

  inputs.nixpkgs.url = "github:nixos/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      forAllSystems =
        f:
        nixpkgs.lib.genAttrs [
          "aarch64-darwin"
          "aarch64-linux"
          "x86_64-linux"
        ] (system: f nixpkgs.legacyPackages.${system});
    in
    {
      packages = forAllSystems (pkgs: rec {
        default = stylus-build;
        stylus-build = pkgs.callPackage ./pkgs/stylus-build.nix { };
      });

      checks = forAllSystems (pkgs: import ./checks { inherit self pkgs; });

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [ pkgs.nodejs ];
          STYLUS_BUILD_EXTENSION = self.packages.${pkgs.stdenv.hostPlatform.system}.stylus-build.stylus;
        };
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt-tree);
    };
}
