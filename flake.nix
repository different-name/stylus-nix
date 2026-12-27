{
  description = "Compile usercss styles into a Firefox storage.js for Stylus";

  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixos-unstable";

    flake-parts = {
      url = "github:hercules-ci/flake-parts";
      inputs.nixpkgs-lib.follows = "nixpkgs";
    };

    systems.url = "github:nix-systems/default";
  };

  outputs =
    inputs:
    inputs.flake-parts.lib.mkFlake { inherit inputs; } {
      systems = import inputs.systems;

      perSystem = { self', pkgs, ... }: {
        packages = {
          default = self'.packages.stylus-build;
          stylus-build = pkgs.callPackage ./nix/package.nix { };
        };

        checks = {
          inherit (self'.packages) stylus-build;
          catppuccin = pkgs.callPackage ./nix/catppuccin-check.nix { inherit (self'.packages) stylus-build; };
        };

        devShells.default = pkgs.mkShell {
          packages = [ pkgs.nodejs ];
          STYLUS_BUILD_EXTENSION = self'.packages.stylus-build.stylus;
        };

        formatter = pkgs.nixfmt-tree;
      };
    };
}
