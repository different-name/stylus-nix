{
  self,
  pkgs,
  home-manager,
}:
let
  inherit (pkgs.stdenv.hostPlatform) system;
  inherit (self.packages.${system}) stylus-build;
in
{
  inherit stylus-build;

  catppuccin = pkgs.callPackage ./catppuccin.nix { inherit stylus-build; };

  home-module = import ./home-module.nix { inherit self pkgs home-manager; };

  formatting = pkgs.runCommand "formatting" { nativeBuildInputs = [ self.formatter.${system} ]; } ''
    cp -r ${self} src
    chmod -R u+w src
    cd src
    treefmt --ci --no-cache --tree-root "$PWD"
    touch $out
  '';
}
