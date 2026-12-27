{
  self,
  pkgs,
}:
let
  inherit (pkgs.stdenv.hostPlatform) system;
  inherit (self.packages.${system}) stylus-build;
in
{
  inherit stylus-build;

  catppuccin = pkgs.callPackage ./catppuccin.nix { inherit stylus-build; };

  formatting = pkgs.runCommand "formatting" { nativeBuildInputs = [ self.formatter.${system} ]; } ''
    cp -r ${self} src
    chmod -R u+w src
    cd src
    treefmt --ci --no-cache --tree-root "$PWD"
    touch $out
  '';
}
