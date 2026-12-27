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
      # the checks' own inputs stay out of consumers' locks
      checkInputs = nixpkgs.lib.mapAttrs (_: node: builtins.fetchTree node.locked) (
        removeAttrs (nixpkgs.lib.importJSON ./checks/flake.lock).nodes [ "root" ]
      );
    in
    {
      homeModules = {
        default = self.homeModules.stylus-nix;
        stylus-nix = ./modules;
      };

      packages = forAllSystems (pkgs: rec {
        default = stylus-build;
        stylus-build = pkgs.callPackage ./pkgs/stylus-build.nix { };
      });

      checks = forAllSystems (
        pkgs:
        import ./checks {
          inherit self pkgs;
          inherit (checkInputs) home-manager;
        }
      );

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [ pkgs.nodejs ];
          STYLUS_BUILD_EXTENSION = self.packages.${pkgs.stdenv.hostPlatform.system}.stylus-build.stylus;
        };
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt-tree);
    };
}
